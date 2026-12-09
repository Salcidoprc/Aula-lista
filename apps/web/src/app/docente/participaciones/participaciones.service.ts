import { Injectable, inject } from '@angular/core';
import { Api } from '../../api/api';
import { listarParticipaciones } from '../../api/fn/participaciones/listar-participaciones';
import { AlumnoMatrizDto } from '../../api/models/alumno-matriz-dto';
import { CrearNota } from '../../api/models/crear-nota';
import { GrupoDto } from '../../api/models/grupo-dto';
import { ParticipacionDto } from '../../api/models/participacion-dto';
import { PeriodoDto } from '../../api/models/periodo-dto';
import { ParticipacionEnCola } from '../../core/sincronizacion/almacen-local';
import {
  ColaSincronizacion,
  ParticipacionEnviada,
} from '../../core/sincronizacion/cola-sincronizacion';
import { EvaluacionService } from '../evaluacion/evaluacion.service';

/**
 * Participaciones extra (SPEC-03, RF-110, RF-111). Leer guarda una copia en el dispositivo; dar y quitar pasan por la
 * cola sin conexión, sin botón "Guardar". Lo que vale una se cambia en la configuración del grupo.
 */
@Injectable({ providedIn: 'root' })
export class ParticipacionesService {
  private readonly api = inject(Api);
  private readonly cola = inject(ColaSincronizacion);
  private readonly evaluacion = inject(EvaluacionService);

  grupo(id: string): Promise<GrupoDto> {
    return this.evaluacion.grupo(id);
  }

  periodos(grupoId: string): Promise<PeriodoDto[]> {
    return this.evaluacion.periodos(grupoId);
  }

  /** Número, nombre y si sigue activo; la misma copia que usa pasar lista. */
  alumnos(grupoId: string): Promise<AlumnoMatrizDto[]> {
    return this.cola.conCopia(`alumnos:${grupoId}`, () => this.evaluacion.alumnos(grupoId));
  }

  /** Las participaciones de la unidad. */
  participaciones(grupoId: string, unidad: PeriodoDto): Promise<ParticipacionDto[]> {
    return this.cola.conCopia(`participaciones:${grupoId}:${unidad.id}`, () =>
      this.api.invoke(listarParticipaciones, {
        id: grupoId,
        desde: unidad.inicio,
        hasta: unidad.fin,
      }),
    );
  }

  pendientes(grupoId: string): Promise<readonly ParticipacionEnCola[]> {
    return this.cola.participacionesPendientes(grupoId);
  }

  /** Con `observacion` es negativa (RN-131). */
  dar(
    grupoId: string,
    alumnoId: string,
    fecha: string,
    id?: string,
    observacion?: string,
  ): Promise<ParticipacionEnCola> {
    return this.cola.darParticipacion(
      grupoId,
      alumnoId,
      fecha,
      id,
      observacion !== undefined ? { observacion } : undefined,
    );
  }

  /** Una observación suelta: la misma nota de la ficha del alumno, también sin conexión. */
  anotar(alumnoId: string, nota: CrearNota): Promise<void> {
    return this.cola.guardarNota(alumnoId, nota);
  }

  quitar(participacion: {
    id: string;
    grupoId: string;
    alumnoId: string;
    fecha: string;
  }): Promise<void> {
    return this.cola.quitarParticipacion(participacion);
  }

  alEnviar(oyente: (enviada: ParticipacionEnviada) => void): () => void {
    return this.cola.alEnviarParticipacion(oyente);
  }
}
