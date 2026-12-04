import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ActividadDto } from '../../api/models/actividad-dto';
import { AlumnoMatrizDto } from '../../api/models/alumno-matriz-dto';
import { CambioCelda } from '../../api/models/cambio-celda';
import { CeldaDto } from '../../api/models/celda-dto';
import { CriterioCambio } from '../../api/models/criterio-cambio';
import { CriterioDto } from '../../api/models/criterio-dto';
import { GrupoDto } from '../../api/models/grupo-dto';
import { MatrizCalificacionesDto } from '../../api/models/matriz-calificaciones-dto';
import { PeriodoDto } from '../../api/models/periodo-dto';
import { Forma, Marca } from '../../core/calculo/calculo';
import { codigoDeError } from '../../core/errores/problema';
import {
  EquipoDeActividad,
  SIN_ALUMNO,
  composicion,
  conCambios,
  conCeldas,
  llaveCelda,
} from '../../core/sincronizacion/celdas';
import { ColaSincronizacion } from '../../core/sincronizacion/cola-sincronizacion';
import { AvisosService } from '../../shared/avisos/avisos.service';
import { mostrarFecha } from '../../shared/fechas';
import { claveGrado } from '../../shared/grados';
import { Icono } from '../../shared/iconos';
import { controlarPortada } from '../../shared/portada/portada.service';
import { portadaDeGrupo } from '../grupos/grupos.service';
import { EvaluacionService } from './evaluacion.service';
import {
  Captura as CapturaCelda,
  celdaVacia,
  cambio,
  dosDecimales,
  indexar,
  interpretar,
  numero,
  resultadoAlumno,
  textoCelda,
  validarValor,
  valorDeCelda,
} from './matriz';

const RAPIDOS = ['10', '9', '8', '7', '6', '5'] as const;

/**
 * SPEC-03, "Captura por alumno" (RF-112, RN-127 a RN-130): un rubro y un alumno, con todas las actividades del
 * rubro una debajo de otra. Es la vista por actividad girada: las filas son actividades y el alumno se cambia
 * arriba (flechas o selector) o al terminar con "Siguiente alumno". Usa la misma matriz, las mismas reglas de
 * captura y la misma cola sin conexión. Nada se anima al avanzar ni al cambiar de alumno (reglas/07).
 */
@Component({
  selector: 'app-captura-alumno',
  imports: [TranslocoDirective, RouterLink, NgTemplateOutlet, Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="pantalla pantalla--ancha"
      [attr.data-grado]="clave() ?? null"
      *transloco="let t; prefix: 'capturaAlumno'"
    >
      <a class="volver" [routerLink]="['/grupos', id()]" [queryParams]="{ unidad: periodoId() }">
        <app-icono nombre="volver" />
        {{ t('volver') }}
      </a>

      @if (error(); as codigo) {
        <div class="aviso aviso--error" role="alert">
          <p>{{ texto('errores.' + codigo) }}</p>
          <button class="boton boton--secundario" type="button" (click)="cargar()">
            {{ t('reintentar') }}
          </button>
        </div>
      } @else if (!matriz()) {
        <div role="status" [attr.aria-label]="t('cargando')">
          <span class="esqueleto titulo-esqueleto" aria-hidden="true"></span>
          @for (i of [1, 2, 3, 4]; track i) {
            <span class="esqueleto fila-esqueleto" aria-hidden="true"></span>
          }
        </div>
      } @else if (!rubro() || rubro()!.comportamiento === 'asistencia') {
        <p class="aviso aviso--error" role="alert">{{ texto('errores.no_encontrado') }}</p>
      } @else {
        <hgroup>
          <h1 tabindex="-1">{{ rubro()!.nombre }}</h1>
          <p class="dato-suave">
            {{ t('subtitulo') }}
            @if (periodo(); as p) {
              · {{ p.nombre }}
            }
          </p>
        </hgroup>

        @if (activos().length === 0) {
          <p class="dato-suave">{{ t('sinAlumnos') }}</p>
        } @else if (actividades().length === 0) {
          <section class="vacio" aria-labelledby="sin-actividades">
            <h2 id="sin-actividades">{{ t('sinActividades.titulo') }}</h2>
            <p class="dato-suave">{{ t('sinActividades.texto') }}</p>
          </section>
        } @else {
          @let a = elegido()!;
          <div class="elegir-alumno">
            <button
              class="boton-icono"
              type="button"
              [disabled]="indiceAlumno() === 0"
              [attr.aria-label]="t('anterior')"
              (click)="irAAlumno(indiceAlumno() - 1, $event)"
            >
              <app-icono nombre="volver" />
            </button>
            <label class="quien">
              <span class="solo-lector">{{ t('elegir') }}</span>
              <span class="selector">
                <select id="alumno" (change)="elegir($event)">
                  @for (x of activos(); track x.id) {
                    <option
                      [value]="x.id"
                      [selected]="x.id === a.id"
                      [textContent]="nombreDe(x)"
                    ></option>
                  }
                </select>
              </span>
            </label>
            <button
              class="boton-icono"
              type="button"
              [disabled]="indiceAlumno() === activos().length - 1"
              [attr.aria-label]="t('siguiente')"
              (click)="irAAlumno(indiceAlumno() + 1, $event)"
            >
              <app-icono nombre="siguiente" />
            </button>
            <p class="posicion dato-suave cifras" aria-live="polite">
              <span class="solo-lector">{{ nombreDe(a) }}.</span>
              {{ t('posicion', { n: indiceAlumno() + 1, total: activos().length }) }}
            </p>
          </div>

          <div class="resumen">
            <p class="avance cifras">
              {{ t('avance', { capturadas: capturadas(), total: actividades().length }) }}
              <span class="progreso" aria-hidden="true">
                <span [style.inline-size.%]="porcentaje()"></span>
              </span>
            </p>
            @if (conPromedios()) {
              <p class="promedio">
                <span class="dato-suave">{{ t('promedio') }}</span>
                <span class="cifras valor-promedio">{{ promedio() }}</span>
              </p>
            }
          </div>

          @if (soloLectura()) {
            <p class="aviso aviso--pendiente">{{ t('soloLectura') }}</p>
          }

          <div class="columnas">
            <div class="principal">
              <!-- Una lista nueva por alumno: lo escrito a medias no pasa al siguiente. -->
              @for (clave of [a.id]; track clave) {
                <ol
                  class="actividades"
                  [attr.data-alumno]="a.id"
                  [attr.aria-label]="t('lista', { alumno: nombreDe(a) })"
                >
                  @for (act of actividades(); track act.id) {
                    <ng-container
                      [ngTemplateOutlet]="fila"
                      [ngTemplateOutletContext]="{ $implicit: act }"
                    />
                  }
                </ol>
              }

              <div class="terminar">
                @if (siguienteAlumno(); as s) {
                  <button
                    id="siguiente-alumno"
                    class="boton boton--secundario"
                    type="button"
                    (click)="irAAlumno(indiceAlumno() + 1, $event)"
                  >
                    {{ t('siguienteAlumno') }}
                    <span class="dato-suave">{{ nombreDe(s) }}</span>
                    <app-icono nombre="siguiente" />
                  </button>
                } @else {
                  <p class="dato-suave">{{ t('ultimo') }}</p>
                  <a
                    id="siguiente-alumno"
                    class="boton boton--secundario"
                    [routerLink]="['/grupos', id()]"
                    [queryParams]="{ unidad: periodoId() }"
                    >{{ t('terminar') }}</a
                  >
                }
              </div>

              @if (!soloLectura()) {
                <div #pieTeclado class="pie-accion teclado-celular solo-celular">
                  <ng-container [ngTemplateOutlet]="teclado" />
                </div>
              }
            </div>

            @if (!soloLectura()) {
              <aside class="lateral solo-escritorio" [attr.aria-label]="t('teclado.titulo')">
                <ng-container [ngTemplateOutlet]="teclado" />
              </aside>
            }
          </div>
        }
      }

      <ng-template #fila let-act>
        @let celda = celdaDe(act.id);
        @let fallo = errores().get(act.id);
        @let equipo = equipoDe(act);
        <li
          class="fila"
          [class.activa]="activo() === act.id"
          [class.con-criterios]="conCriterios()"
          [attr.data-actividad]="act.id"
        >
          <button
            class="actividad"
            type="button"
            [disabled]="soloLectura()"
            [attr.aria-current]="activo() === act.id ? 'true' : null"
            (click)="activar(act.id)"
          >
            <span class="nombre">{{ act.nombre }}</span>
            @if (act.fecha) {
              <span class="fecha dato-suave cifras">{{ fecha(act.fecha) }}</span>
            }
          </button>

          @if (conCriterios()) {
            <div class="criterios-fila" role="group" [attr.aria-label]="act.nombre">
              @for (c of rubro()!.criterios; track c.id) {
                @let vc = criterioDe(celda, c.id);
                @if (c.forma === 'cumplimiento') {
                  <div class="criterio">
                    <span
                      class="etiqueta-criterio"
                      [id]="'c-' + act.id + '-' + c.id"
                      [attr.title]="c.nombre"
                      >{{ c.nombre }}</span
                    >
                    <div
                      class="par"
                      role="group"
                      [attr.aria-labelledby]="'c-' + act.id + '-' + c.id"
                    >
                      @for (m of marcasCumplimiento; track m) {
                        <button
                          type="button"
                          class="marca marca--chica"
                          [attr.data-marca]="m"
                          [attr.aria-pressed]="vc?.marca === m"
                          [attr.aria-label]="texto('captura.marca.' + m)"
                          [disabled]="soloLectura() || bloqueadaPorMarca(celda)"
                          (focus)="activar(act.id, c.id)"
                          (click)="capturarCriterio(act.id, c, vc?.marca === m ? '' : m)"
                        >
                          {{ m === 'cumplio' ? '✓' : '✗' }}
                        </button>
                      }
                    </div>
                  </div>
                } @else {
                  <div class="criterio">
                    <label
                      class="etiqueta-criterio"
                      [for]="'c-' + act.id + '-' + c.id"
                      [attr.title]="c.nombre"
                      >{{ c.nombre }}</label
                    >
                    <input
                      class="celda celda--chica cifras"
                      [id]="'c-' + act.id + '-' + c.id"
                      [attr.data-campo]="act.id + ':' + c.id"
                      inputmode="decimal"
                      enterkeyhint="next"
                      autocomplete="off"
                      [class.con-valor]="vc?.valor !== null && vc?.valor !== undefined"
                      [value]="
                        vc?.valor === null || vc?.valor === undefined ? '' : numero(vc.valor)
                      "
                      [readOnly]="soloLectura() || bloqueadaPorMarca(celda)"
                      [attr.aria-invalid]="errorCriterio(act.id, c.id) ? true : null"
                      [attr.aria-describedby]="
                        errorCriterio(act.id, c.id) ? 'error-' + act.id : null
                      "
                      (focus)="activar(act.id, c.id)"
                      (change)="capturarCriterio(act.id, c, valor($event))"
                      (keydown.enter)="$event.preventDefault(); siguiente(act.id, c.id)"
                    />
                  </div>
                }
              }
              <div class="resultado">
                <span class="etiqueta-criterio">{{ texto('captura.resultado') }}</span>
                <span class="cifras valor-resultado">{{ resultadoDe(celda) }}</span>
              </div>
            </div>
          } @else if (forma() === 'cumplimiento') {
            <div class="par" role="group" [attr.aria-label]="act.nombre">
              @for (m of marcasCumplimiento; track m) {
                <button
                  type="button"
                  class="marca"
                  [attr.data-marca]="m"
                  [attr.data-campo]="act.id + ':' + m"
                  [attr.aria-pressed]="celda?.marca === m"
                  [attr.aria-label]="texto('captura.marca.' + m)"
                  [disabled]="soloLectura()"
                  (focus)="activar(act.id)"
                  (click)="capturarMarca(act.id, celda?.marca === m ? 'ninguna' : m)"
                >
                  {{ m === 'cumplio' ? '✓' : '✗' }}
                </button>
              }
            </div>
          } @else {
            <input
              class="celda cifras"
              [attr.data-campo]="act.id"
              inputmode="decimal"
              enterkeyhint="next"
              autocomplete="off"
              [attr.aria-label]="t('calificacionDe', { actividad: act.nombre })"
              [class.con-valor]="!celdaVacia(celda)"
              [value]="textoCelda(celda)"
              [readOnly]="soloLectura()"
              [attr.aria-invalid]="fallo ? true : null"
              [attr.aria-describedby]="fallo ? 'error-' + act.id : null"
              (focus)="activar(act.id); seleccionar($event)"
              (change)="capturarTexto(act.id, valor($event))"
              (keydown.enter)="
                $event.preventDefault(); capturarTexto(act.id, valor($event)); siguiente(act.id)
              "
              (keydown.arrowdown)="$event.preventDefault(); siguiente(act.id)"
              (keydown.arrowup)="$event.preventDefault(); anterior(act.id)"
            />
          }

          @if ((forma() === 'cumplimiento' || conCriterios()) && marcaEspecial(celda); as m) {
            <span class="marca-especial">{{ texto('captura.marca.' + m) }}</span>
          }

          <!-- RN-129: por equipo, lo de aquí es un ajuste solo de este alumno. -->
          @if (equipo) {
            <div class="ajuste">
              @if (celda?.origen === 'ajustada') {
                <span class="ajustado">{{ t('equipo.ajustado', { equipo: equipo.nombre }) }}</span>
                @if (!soloLectura()) {
                  <button class="enlace" type="button" (click)="quitarAjuste(act.id)">
                    {{ texto('captura.equipo.quitarAjuste') }}
                  </button>
                }
              } @else if (celda?.origen === 'equipo' && !celdaVacia(celda)) {
                <span class="dato-suave">{{
                  t('equipo.delEquipo', { equipo: equipo.nombre })
                }}</span>
              } @else {
                <span class="dato-suave">{{
                  t('equipo.porEquipo', { equipo: equipo.nombre })
                }}</span>
              }
            </div>
          }

          @if (fallo) {
            <p class="error" [id]="'error-' + act.id" role="alert">
              {{ texto('errores.' + fallo) }}
            </p>
          }
        </li>
      </ng-template>

      <ng-template #teclado>
        <div class="teclado" role="group" [attr.aria-label]="t('teclado.titulo')">
          <p class="para" aria-live="polite">
            @if (actividadActiva(); as act) {
              <span class="dato-suave">{{ t('teclado.para') }}</span>
              <span class="nombre-activo">{{ act.nombre }}</span>
            } @else {
              <span>{{ t('teclado.listo') }}</span>
            }
          </p>
          <div class="teclas" [class.solo-marcas]="forma() === 'cumplimiento' && !conCriterios()">
            @if (forma() === 'numerica' || conCriterios()) {
              @for (n of rapidos; track n) {
                <button
                  type="button"
                  class="tecla cifras"
                  [disabled]="!actividadActiva() || teclaNumericaBloqueada()"
                  (pointerdown)="$event.preventDefault()"
                  (click)="tecla(n)"
                >
                  {{ n }}
                </button>
              }
            }
            <button
              type="button"
              class="tecla tecla--marca"
              [disabled]="!actividadActiva()"
              (pointerdown)="$event.preventDefault()"
              (click)="tecla('no_entrego')"
            >
              {{ texto('captura.marca.no_entrego') }}
            </button>
            <button
              type="button"
              class="tecla tecla--marca"
              [disabled]="!actividadActiva()"
              (pointerdown)="$event.preventDefault()"
              (click)="tecla('exento')"
            >
              {{ texto('captura.marca.exento') }}
            </button>
          </div>
        </div>
      </ng-template>
    </div>
  `,
  styles: `
    hgroup {
      display: grid;
      gap: var(--espacio-1);
      min-width: 0;
    }

    hgroup h1 {
      overflow-wrap: anywhere;
    }

    /* El alumno: flechas a los lados del selector, como el día en la asistencia. */
    .elegir-alumno {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      gap: var(--espacio-2);
      padding: var(--espacio-2);
      border-radius: var(--radio-lg);
      background: var(--color-superficie-hundida);
      container-type: inline-size;
    }

    /* El selector va sobre el fondo hundido de la barra: hoja clara, con el renglón de cuaderno abajo. */
    .quien select {
      inline-size: 100%;
      min-inline-size: 0;
      min-block-size: var(--tactil-minimo);
      padding: 0 var(--espacio-6) 0 var(--espacio-3);
      border: 0;
      border-radius: var(--radio-md);
      appearance: none;
      background: var(--color-superficie);
      box-shadow: inset 0 -1px 0 var(--color-texto-tenue);
      color: var(--color-texto);
      font: inherit;
      font-size: var(--texto-base);
      font-weight: var(--peso-fuerte);
      text-overflow: ellipsis;
      cursor: pointer;
    }

    .quien select:focus-visible {
      box-shadow: var(--foco);
      outline: none;
    }

    .posicion {
      grid-column: 1 / -1;
      font-size: var(--texto-sm);
      text-align: center;
    }

    @media (min-width: 48rem) {
      .elegir-alumno {
        max-inline-size: 36rem;
      }
    }

    .resumen {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--espacio-2) var(--espacio-5);
    }

    .avance {
      display: grid;
      flex: 1 1 16rem;
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      gap: var(--espacio-3);
      color: var(--color-texto-suave);
      font-size: var(--texto-sm);
    }

    .promedio {
      display: flex;
      align-items: baseline;
      gap: var(--espacio-2);
      font-size: var(--texto-sm);
    }

    .valor-promedio {
      font-size: var(--texto-lg);
      font-weight: var(--peso-fuerte);
      color: var(--grado-tinta);
    }

    .principal {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      align-content: start;
      gap: var(--espacio-4);
    }

    .actividades {
      display: grid;
      margin: 0;
      padding: 0;
      list-style: none;
      border-top: 1px solid var(--color-divisoria);
      container-type: inline-size;
    }

    /* Fila: nombre y fecha de la actividad a la izquierda, la celda a la derecha, al alcance del pulgar. */
    .fila {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      column-gap: var(--espacio-3);
      padding-block: var(--espacio-2);
      border-bottom: 1px solid var(--color-divisoria);
      scroll-margin-block: var(--espacio-4) calc(var(--alto-pie-accion, 0px) + var(--espacio-4));
    }

    .fila.con-criterios {
      grid-template-columns: minmax(0, 1fr);
      row-gap: var(--espacio-2);
    }

    .fila.activa {
      background: var(--grado-tinte);
      box-shadow: inset 3px 0 0 var(--grado-trazo);
    }

    .actividad {
      display: flex;
      flex-wrap: wrap;
      align-content: center;
      align-items: baseline;
      column-gap: var(--espacio-2);
      min-height: var(--tactil-minimo);
      padding: 0 var(--espacio-2);
      border: 0;
      border-radius: var(--radio-md);
      background: none;
      color: inherit;
      font: inherit;
      text-align: start;
      cursor: pointer;
    }

    .actividad:disabled {
      cursor: default;
    }

    .actividad:focus-visible {
      box-shadow: var(--foco);
    }

    .actividad .nombre {
      font-weight: var(--peso-medio);
      overflow-wrap: anywhere;
    }

    .actividad .fecha {
      font-size: var(--texto-sm);
    }

    /* La celda grande: 56 × 44, cifras tabulares y centradas (DESIGN.md), igual que la vista por actividad. */
    .celda {
      inline-size: 3.5rem;
      block-size: 2.75rem;
      padding: 0;
      border: 0;
      border-radius: var(--radio-md);
      background: var(--color-superficie-hundida);
      box-shadow: inset 0 -1px 0 var(--color-texto-tenue);
      color: var(--color-texto);
      font-size: var(--texto-lg);
      font-weight: var(--peso-fuerte);
      text-align: center;
      transition: background-color var(--dur-small) var(--ease-out);
    }

    .celda--chica {
      inline-size: 3.25rem;
      block-size: var(--tactil-minimo);
      font-size: var(--texto-base);
    }

    .celda.con-valor {
      background: var(--grado-tinte);
      color: var(--grado-tinta);
      box-shadow: none;
    }

    .celda:focus-visible {
      background: var(--color-superficie);
      box-shadow: var(--foco);
      outline: none;
      transition: none;
    }

    .celda[aria-invalid='true'] {
      box-shadow: inset 0 0 0 2px var(--color-peligro);
    }

    .celda:read-only {
      box-shadow: none;
    }

    .par {
      display: flex;
      gap: var(--espacio-2);
    }

    @container (max-width: 22rem) {
      .fila {
        grid-template-columns: minmax(0, 1fr);
        row-gap: var(--espacio-2);
      }

      .fila > .par,
      .fila > .celda {
        justify-self: end;
      }
    }

    .marca-especial {
      grid-column: 1 / -1;
      justify-self: end;
      font-size: var(--texto-sm);
      font-weight: var(--peso-medio);
      color: var(--color-aviso-tinta);
    }

    .criterios-fila {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      gap: var(--espacio-3);
      padding-inline-start: var(--espacio-2);
    }

    .criterio,
    .resultado {
      display: grid;
      gap: var(--espacio-1);
      justify-items: start;
    }

    .etiqueta-criterio {
      display: -webkit-box;
      max-inline-size: 10rem;
      overflow: hidden;
      color: var(--color-texto-suave);
      font-size: var(--texto-xs);
      overflow-wrap: anywhere;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }

    .resultado {
      margin-inline-start: auto;
      justify-items: end;
    }

    .valor-resultado {
      display: inline-grid;
      place-items: center;
      min-block-size: var(--tactil-minimo);
      font-size: var(--texto-lg);
      font-weight: var(--peso-fuerte);
      color: var(--grado-tinta);
    }

    .ajuste {
      grid-column: 1 / -1;
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: end;
      gap: var(--espacio-1) var(--espacio-3);
      padding-inline: var(--espacio-2);
      font-size: var(--texto-sm);
      text-align: end;
    }

    .ajuste .enlace {
      display: inline-flex;
      align-items: center;
      min-block-size: var(--tactil-minimo);
    }

    .ajustado {
      font-weight: var(--peso-medio);
      color: var(--color-aviso-tinta);
    }

    .fila .error {
      grid-column: 1 / -1;
      padding-inline: var(--espacio-2);
    }

    .terminar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: end;
      gap: var(--espacio-2) var(--espacio-3);
    }

    .terminar .boton {
      flex-wrap: wrap;
      max-inline-size: 100%;
    }

    .terminar .boton .dato-suave {
      font-weight: var(--peso-normal);
      overflow-wrap: anywhere;
    }

    @media (hover: hover) and (pointer: fine) {
      .actividad:hover .nombre {
        text-decoration: underline;
        text-underline-offset: 0.2em;
      }
    }

    .titulo-esqueleto {
      display: block;
      inline-size: 12rem;
      block-size: 2rem;
      margin-block-end: var(--espacio-4);
    }

    .fila-esqueleto {
      display: block;
      block-size: 3.25rem;
      margin-block-end: var(--espacio-2);
    }
  `,
})
export class CapturaAlumno implements OnInit {
  private readonly servicio = inject(EvaluacionService);
  private readonly cola = inject(ColaSincronizacion);
  private readonly avisos = inject(AvisosService);
  private readonly i18n = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly pintarPortada = controlarPortada();
  protected readonly numero = numero;
  protected readonly textoCelda = textoCelda;
  protected readonly celdaVacia = celdaVacia;
  protected readonly rapidos = RAPIDOS;
  protected readonly marcasCumplimiento: readonly Marca[] = ['cumplio', 'no_cumplio'];

  readonly id = input.required<string>();
  readonly periodoId = input.required<string>();
  readonly rubroId = input.required<string>();
  /** `?alumno=`: cambiar de alumno solo cambia la consulta, así no se anima ni se pierde el foco (app.ts). */
  readonly alumno = input<string>();

  protected readonly grupo = signal<GrupoDto | null>(null);
  protected readonly periodos = signal<PeriodoDto[]>([]);
  protected readonly matriz = signal<MatrizCalificacionesDto | null>(null);
  protected readonly error = signal<string | null>(null);
  /** La actividad (y el criterio) sobre la que actúa el teclado rápido. */
  protected readonly activo = signal<string | null>(null);
  private readonly criterioActivo = signal<string | null>(null);
  /** Errores de captura por actividad, del cliente o del servidor (`CeldaRechazada`). */
  protected readonly errores = signal<ReadonlyMap<string, string>>(new Map());
  private readonly erroresCriterio = signal<ReadonlySet<string>>(new Set());

  protected readonly clave = computed(() => {
    const g = this.grupo();
    return g ? claveGrado(g.nivel, g.grado) : undefined;
  });
  protected readonly periodo = computed(() =>
    this.periodos().find((p) => p.id === this.periodoId()),
  );
  protected readonly indice = computed(() => {
    const m = this.matriz();
    return m ? indexar(m) : null;
  });
  private readonly rubroMatriz = computed(() =>
    this.matriz()?.rubros.find((r) => r.rubro.id === this.rubroId()),
  );
  protected readonly rubro = computed(() => this.rubroMatriz()?.rubro);
  /** En el mismo orden que en Calificaciones (RN-127). */
  protected readonly actividades = computed<readonly ActividadDto[]>(
    () => this.rubroMatriz()?.actividades ?? [],
  );
  protected readonly forma = computed(() => (this.rubro()?.forma ?? 'numerica') as Forma);
  protected readonly conCriterios = computed(() => (this.rubro()?.criterios.length ?? 0) > 0);
  protected readonly soloLectura = computed(
    () => !!this.matriz()?.soloLectura || !!this.grupo()?.archivadoEn,
  );
  protected readonly conPromedios = computed(() => this.matriz()?.conPromedios !== false);
  protected readonly activos = computed(() =>
    [...(this.indice()?.alumnosActivos ?? [])].sort(
      (a, b) => Number(a.numeroLista) - Number(b.numeroLista),
    ),
  );
  /** El alumno de la consulta; si no está o ya es baja, el primero de la lista. */
  protected readonly elegido = computed<AlumnoMatrizDto | undefined>(() => {
    const lista = this.activos();
    return lista.find((a) => a.id === this.alumno()) ?? lista[0];
  });
  protected readonly indiceAlumno = computed(() =>
    this.activos().findIndex((a) => a.id === this.elegido()?.id),
  );
  protected readonly siguienteAlumno = computed(() => this.activos()[this.indiceAlumno() + 1]);
  protected readonly capturadas = computed(
    () => this.actividades().filter((a) => !celdaVacia(this.celdaDe(a.id))).length,
  );
  protected readonly porcentaje = computed(() => {
    const total = this.actividades().length;
    return total === 0 ? 0 : Math.round((this.capturadas() / total) * 100);
  });
  /** RN-130: el promedio del alumno en el rubro, solo si hay promedios (Pro, RN-097). */
  protected readonly promedio = computed(() => {
    const m = this.matriz();
    const i = this.indice();
    const a = this.elegido();
    if (!m || !i || !a || !this.conPromedios()) {
      return '—';
    }
    return dosDecimales(resultadoAlumno(m, i, a.id).rubros.get(this.rubroId()) ?? null);
  });
  protected readonly actividadActiva = computed(() =>
    this.actividades().find((a) => a.id === this.activo()),
  );
  /** Con criterios, los números del teclado van al criterio numérico con foco. */
  protected readonly teclaNumericaBloqueada = computed(() => {
    if (!this.conCriterios()) {
      return false;
    }
    const c = this.rubro()?.criterios.find((x) => x.id === this.criterioActivo());
    return !c || c.forma !== 'numerica';
  });

  private readonly pieTeclado = viewChild<ElementRef<HTMLElement>>('pieTeclado');

  constructor() {
    // El teclado fijo cambia de alto con el texto grande y la rotación: se mide para que la fila activa no
    // quede debajo (scroll-margin de .fila lee --alto-pie-accion). Igual que en la vista por actividad.
    const raiz = document.documentElement;
    let medidor: ResizeObserver | undefined;
    const soltar = () => {
      medidor?.disconnect();
      raiz.style.removeProperty('--alto-pie-accion');
    };
    effect(() => {
      const pie = this.pieTeclado()?.nativeElement;
      soltar();
      if (!pie || typeof ResizeObserver === 'undefined') {
        return;
      }
      medidor = new ResizeObserver(() => {
        const alto = pie.getBoundingClientRect().height;
        if (alto > 0) {
          raiz.style.setProperty('--alto-pie-accion', `${Math.ceil(alto)}px`);
        } else {
          raiz.style.removeProperty('--alto-pie-accion');
        }
      });
      medidor.observe(pie);
    });
    inject(DestroyRef).onDestroy(soltar);

    // Otro alumno: errores limpios y el teclado en su primera actividad sin capturar.
    effect(() => {
      const alumno = this.elegido()?.id;
      untracked(() => {
        this.errores.set(new Map());
        this.erroresCriterio.set(new Set());
        this.activar(alumno ? this.primeraSinCaptura() : null);
      });
    });

    const dejar = this.cola.alConfirmar(({ vigentes, rechazadas }) => {
      const m = this.matriz();
      if (!m) {
        return;
      }
      const propias = new Set(this.indice()?.actividades.map((a) => a.id));
      const deAqui = new Map([...vigentes].filter(([llave]) => propias.has(llave.split(':')[0])));
      this.matriz.set(conCeldas(m, deAqui));
      const alumno = this.elegido()?.id;
      const nuevos = new Map(this.errores());
      for (const r of rechazadas) {
        if (r.alumnoId === alumno && this.actividades().some((a) => a.id === r.actividadId)) {
          nuevos.set(r.actividadId, r.codigo);
        }
      }
      this.errores.set(nuevos);
    });
    inject(DestroyRef).onDestroy(dejar);
  }

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.error.set(null);
    try {
      const [grupo, matriz, periodos] = await Promise.all([
        this.servicio.grupo(this.id()),
        this.servicio.matriz(this.periodoId()),
        this.servicio.periodos(this.id()).catch(() => []),
      ]);
      this.grupo.set(grupo);
      this.pintarPortada(portadaDeGrupo(grupo));
      this.periodos.set(periodos);
      this.matriz.set(matriz);
      this.activar(this.primeraSinCaptura());
    } catch (e) {
      this.error.set(codigoDeError(e));
    }
  }

  protected texto(clave: string): string {
    return this.i18n.translate(clave);
  }

  protected valor(evento: Event): string {
    return (evento.target as HTMLInputElement).value;
  }

  protected seleccionar(evento: Event): void {
    (evento.target as HTMLInputElement).select();
  }

  protected fecha(valor: string): string {
    return mostrarFecha(valor);
  }

  protected nombreDe(a: AlumnoMatrizDto): string {
    return `${a.numeroLista}. ${a.apellidos} ${a.nombres}`;
  }

  protected elegir(evento: Event): void {
    const id = (evento.target as HTMLSelectElement).value;
    void this.irA(id, false);
  }

  /**
   * Cambia de alumno sin animar (reglas/07). Con teclado (Enter en "Siguiente alumno"), el foco va a la primera
   * actividad sin capturar para seguir escribiendo; con un toque no se enfoca ninguna celda, así el celular no
   * abre su teclado encima del teclado rápido, y la lista vuelve arriba.
   */
  protected irAAlumno(indice: number, evento: MouseEvent): void {
    const a = this.activos()[indice];
    if (a) {
      void this.irA(a.id, evento.detail === 0);
    }
  }

  private async irA(alumnoId: string, conTeclado: boolean): Promise<void> {
    await this.router.navigate([], {
      queryParams: { alumno: alumnoId },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    if (conTeclado) {
      // Las celdas del alumno anterior tienen las mismas actividades: se espera a la lista nueva.
      let intentos = 0;
      const enfocar = () => {
        const lista = this.host.nativeElement.querySelector(
          `ol.actividades[data-alumno="${alumnoId}"]`,
        );
        const activo = this.activo();
        if (lista && activo) {
          this.enfocarCelda(activo, this.criterioActivo());
        } else if (++intentos < 30) {
          requestAnimationFrame(enfocar);
        }
      };
      requestAnimationFrame(enfocar);
    } else {
      this.host.nativeElement
        .querySelector<HTMLElement>('.elegir-alumno')
        ?.scrollIntoView({ block: 'nearest' });
    }
  }

  private celdaAlumno(actividadId: string, alumnoId: string): CeldaDto | undefined {
    return this.indice()?.celdas.get(llaveCelda({ actividadId, alumnoId }));
  }

  protected celdaDe(actividadId: string): CeldaDto | undefined {
    const alumno = this.elegido()?.id;
    return alumno ? this.celdaAlumno(actividadId, alumno) : undefined;
  }

  /** El equipo del alumno en una actividad por equipo (con la composición guardada, RN-116). */
  protected equipoDe(actividad: ActividadDto): EquipoDeActividad | undefined {
    const m = this.matriz();
    const alumno = this.elegido()?.id;
    if (!m || !alumno || actividad.modo !== 'por_equipo') {
      return undefined;
    }
    return composicion(m, actividad.id).find((e) => e.alumnoIds.includes(alumno));
  }

  protected criterioDe(celda: CeldaDto | undefined, criterioId: string) {
    return celda?.criterios.find((c) => c.criterioId === criterioId);
  }

  protected resultadoDe(celda: CeldaDto | undefined): string {
    const r = this.rubro();
    return r ? dosDecimales(valorDeCelda(r, celda)) : '—';
  }

  protected bloqueadaPorMarca(celda: CeldaDto | undefined): boolean {
    return celda?.marca === 'no_entrego' || celda?.marca === 'exento';
  }

  protected marcaEspecial(celda: CeldaDto | undefined): Marca | null {
    return this.bloqueadaPorMarca(celda) ? (celda!.marca as Marca) : null;
  }

  protected errorCriterio(actividadId: string, criterioId: string): boolean {
    return this.erroresCriterio().has(`${actividadId}:${criterioId}`);
  }

  protected activar(actividadId: string | null, criterioId: string | null = null): void {
    this.activo.set(actividadId);
    if (actividadId && this.conCriterios() && !criterioId) {
      criterioId = this.rubro()!.criterios.find((c) => c.forma === 'numerica')?.id ?? null;
    }
    this.criterioActivo.set(criterioId);
  }

  private primeraSinCaptura(): string | null {
    const lista = this.actividades();
    return (lista.find((a) => celdaVacia(this.celdaDe(a.id))) ?? lista[0])?.id ?? null;
  }

  /** Pasa a la actividad (o al criterio) siguiente sin animar nada; tras la última, a "Siguiente alumno". */
  protected siguiente(actividadId: string, criterioId?: string): void {
    const lista = this.actividades();
    const i = lista.findIndex((a) => a.id === actividadId);
    const numericos = this.rubro()!.criterios.filter((c) => c.forma === 'numerica');
    if (criterioId) {
      const j = numericos.findIndex((c) => c.id === criterioId);
      if (j >= 0 && j < numericos.length - 1) {
        this.irAActividad(actividadId, numericos[j + 1].id);
        return;
      }
    }
    const otra = lista[i + 1];
    if (otra) {
      this.irAActividad(otra.id, criterioId ? (numericos[0]?.id ?? null) : null);
      return;
    }
    this.activo.set(null);
    const enCelda = (document.activeElement as HTMLElement | null)?.matches?.('.celda, .marca');
    const boton = this.host.nativeElement.querySelector<HTMLElement>('#siguiente-alumno');
    if (enCelda) {
      boton?.focus({ preventScroll: true });
    }
    boton?.scrollIntoView({ block: 'nearest' });
  }

  protected anterior(actividadId: string): void {
    const lista = this.actividades();
    const i = lista.findIndex((a) => a.id === actividadId);
    if (i > 0) {
      this.irAActividad(lista[i - 1].id, null);
    }
  }

  private irAActividad(actividadId: string, criterioId: string | null): void {
    const enCelda = (document.activeElement as HTMLElement | null)?.matches?.('.celda, .marca');
    this.activar(actividadId, criterioId);
    if (enCelda) {
      this.enfocarCelda(actividadId, criterioId, true);
    }
    this.host.nativeElement
      .querySelector<HTMLElement>(`[data-actividad="${actividadId}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }

  private enfocarCelda(actividadId: string, criterioId: string | null, sinDesplazar = false): void {
    const selector = criterioId
      ? `[data-campo="${actividadId}:${criterioId}"]`
      : `[data-campo="${actividadId}"], [data-campo^="${actividadId}:"]`;
    this.host.nativeElement
      .querySelector<HTMLElement>(selector)
      ?.focus({ preventScroll: sinDesplazar });
  }

  private marcarError(actividadId: string, codigo: string | null): void {
    const nuevos = new Map(this.errores());
    if (codigo) {
      nuevos.set(actividadId, codigo);
    } else {
      nuevos.delete(actividadId);
    }
    this.errores.set(nuevos);
  }

  private cambioDe(
    actividadId: string,
    captura: CapturaCelda,
    criterios: CambioCelda['criterios'] = null,
  ): CambioCelda {
    const alumno = this.elegido()!.id;
    return cambio(actividadId, alumno, captura, this.celdaAlumno(actividadId, alumno), criterios);
  }

  protected capturarTexto(actividadId: string, texto: string): void {
    const interpretado = interpretar(texto, this.forma());
    if (interpretado === 'marca_invalida') {
      this.marcarError(actividadId, 'marca_invalida');
      return;
    }
    this.capturar(actividadId, interpretado);
  }

  protected capturarMarca(actividadId: string, marca: Marca): void {
    this.capturar(actividadId, { valor: null, marca });
    if (marca !== 'ninguna') {
      this.siguiente(actividadId);
    }
  }

  private capturar(actividadId: string, captura: CapturaCelda): void {
    const r = this.rubro();
    if (!r || !this.elegido()) {
      return;
    }
    const problema = validarValor(captura.valor, r.califMinima);
    if (problema) {
      this.marcarError(actividadId, problema);
      this.enfocarCelda(actividadId, null);
      return;
    }
    this.marcarError(actividadId, null);
    const anterior = this.celdaDe(actividadId);
    if (
      (anterior?.marca ?? 'ninguna') === captura.marca &&
      String(anterior?.valor ?? '') === String(captura.valor ?? '') &&
      (anterior?.criterios.length ?? 0) === 0
    ) {
      return;
    }
    this.encolar([this.cambioDe(actividadId, captura)]);
  }

  /** Un criterio cambió: se manda la celda con todos sus criterios (RN-112). */
  protected capturarCriterio(actividadId: string, criterio: CriterioDto, texto: string): void {
    const llave = `${actividadId}:${criterio.id}`;
    const forma = criterio.forma as Forma;
    let nuevo: CriterioCambio | null;
    if (texto === '') {
      nuevo = null;
    } else if (forma === 'cumplimiento') {
      nuevo = { criterioId: criterio.id, valor: null, marca: texto };
    } else {
      const valor = texto.trim().replace(',', '.');
      const problema = validarValor(valor, criterio.califMinima);
      if (problema) {
        this.erroresCriterio.update((s) => new Set(s).add(llave));
        this.marcarError(actividadId, problema);
        return;
      }
      nuevo = { criterioId: criterio.id, valor, marca: 'ninguna' };
    }
    this.erroresCriterio.update((s) => {
      const n = new Set(s);
      n.delete(llave);
      return n;
    });
    this.marcarError(actividadId, null);
    const anterior = this.celdaDe(actividadId);
    const actual = this.criterioDe(anterior, criterio.id);
    if (
      String(actual?.valor ?? '') === String(nuevo?.valor ?? '') &&
      (actual?.marca ?? '') === (nuevo?.marca ?? '')
    ) {
      return;
    }
    const criterios = [
      ...(anterior?.criterios ?? [])
        .filter((c) => c.criterioId !== criterio.id)
        .map((c) => ({ criterioId: c.criterioId, valor: c.valor, marca: c.marca })),
      ...(nuevo ? [nuevo] : []),
    ];
    this.encolar([this.cambioDe(actividadId, { valor: null, marca: 'ninguna' }, criterios)]);
  }

  /** RN-129: el alumno vuelve a la calificación de su equipo; se vacía su celda y el equipo se manda otra vez. */
  protected quitarAjuste(actividadId: string): void {
    const actividad = this.actividades().find((a) => a.id === actividadId);
    const equipo = actividad ? this.equipoDe(actividad) : undefined;
    const alumno = this.elegido()?.id;
    if (!equipo || !alumno) {
      return;
    }
    const delEquipo = equipo.alumnoIds
      .map((id) => this.celdaAlumno(actividadId, id))
      .find((c) => c && c.origen !== 'ajustada' && !celdaVacia(c));
    const cambios = [this.cambioDe(actividadId, { valor: null, marca: 'ninguna' })];
    if (delEquipo) {
      cambios.push({
        ...cambio(
          actividadId,
          SIN_ALUMNO,
          {
            valor: delEquipo.valor === null ? null : String(delEquipo.valor),
            marca: delEquipo.marca as Marca,
          },
          undefined,
          delEquipo.criterios.map((c) => ({
            criterioId: c.criterioId,
            valor: c.valor,
            marca: c.marca,
          })),
        ),
        equipoId: equipo.equipoId,
        version: null,
      });
    }
    this.marcarError(actividadId, null);
    this.encolar(cambios);
  }

  /** Teclado rápido: número o marca para la actividad activa, y pasa a la siguiente. */
  protected tecla(valor: (typeof RAPIDOS)[number] | 'no_entrego' | 'exento'): void {
    const actividadId = this.activo();
    if (!actividadId) {
      return;
    }
    if (valor === 'no_entrego' || valor === 'exento') {
      // Tocar otra vez la misma marca la quita: así se deshace sin tecla de borrar.
      if (this.celdaDe(actividadId)?.marca === valor) {
        this.capturar(actividadId, { valor: null, marca: 'ninguna' });
        return;
      }
      this.capturar(actividadId, { valor: null, marca: valor });
      this.siguiente(actividadId);
      return;
    }
    if (this.conCriterios()) {
      const c = this.rubro()!.criterios.find((x) => x.id === this.criterioActivo());
      if (c) {
        this.capturarCriterio(actividadId, c, valor);
        this.siguiente(actividadId, c.id);
      }
      return;
    }
    this.capturar(actividadId, { valor, marca: 'ninguna' });
    if (!this.errores().has(actividadId)) {
      this.siguiente(actividadId);
    }
  }

  /** Se ve al instante; se guarda en el dispositivo y la cola lo manda (RF-037). */
  private encolar(cambios: CambioCelda[]): void {
    const m = this.matriz();
    if (!m) {
      return;
    }
    const nueva = conCambios(m, cambios);
    this.matriz.set(nueva);
    this.servicio.capturar(nueva, cambios, 'alumno').catch(() => {
      this.avisos.mostrar(this.i18n.translate('captura.noSeGuardo'), 'error');
    });
  }
}
