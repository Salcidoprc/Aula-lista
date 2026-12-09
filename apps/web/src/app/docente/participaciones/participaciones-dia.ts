import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
import { AlumnoMatrizDto } from '../../api/models/alumno-matriz-dto';
import { GrupoDto } from '../../api/models/grupo-dto';
import { ParticipacionDto } from '../../api/models/participacion-dto';
import { PeriodoDto } from '../../api/models/periodo-dto';
import { codigoDeError } from '../../core/errores/problema';
import { ParticipacionEnCola } from '../../core/sincronizacion/almacen-local';
import { AvisosService } from '../../shared/avisos/avisos.service';
import { crearEnfoque } from '../../shared/foco';
import { claveGrado } from '../../shared/grados';
import { Icono } from '../../shared/iconos';
import { controlarPortada } from '../../shared/portada/portada.service';
import { diaLargo, moverDia } from '../asistencia/asistencia';
import { hoy } from '../evaluacion/matriz';
import { portadaDeGrupo } from '../grupos/grupos.service';
import { PestanasGrupo } from '../grupos/pestanas-grupo';
import { Hoja } from '../../shared/hoja';
import {
  ParticipacionVisible,
  buscar,
  conPendientes,
  contar,
  delAlumnoEnElDia,
  puntosNetos,
} from './participaciones';
import { ParticipacionesService } from './participaciones.service';

interface FilaParticipacion {
  readonly alumno: AlumnoMatrizDto;
  readonly hoy: number;
  readonly unidad: number;
  readonly negativasHoy: number;
  readonly negativasUnidad: number;
}

type ModoHoja = 'negativa' | 'observacion';

/** Lo mismo que una nota de la ficha (SPEC-03, notas por alumno). */
const LONGITUD_OBSERVACION = 1000;

/**
 * SPEC-03, participaciones extra (RF-110, RF-111, RF-113): se capturan como el pase de lista. Un toque en la fila le
 * suma una al alumno; "−" abre su hoja para una participación negativa con su observación (RN-131) y la nota abre la
 * misma hoja para una observación suelta. La hoja muestra lo del día y deja quitarlo. Todo se guarda en el
 * dispositivo y la cola lo envía; no hay botón "Guardar". Sumar es una acción repetida: no se anima, solo cambian el
 * número y el fondo de la fila (reglas/07). El valor de cada una se cambia solo en la configuración del grupo.
 */
@Component({
  selector: 'app-participaciones-dia',
  imports: [TranslocoDirective, RouterLink, NgTemplateOutlet, PestanasGrupo, Icono, Hoja],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="pantalla pantalla--ancha"
      [attr.data-grado]="clave() ?? null"
      *transloco="let t; prefix: 'participaciones'"
    >
      <a class="volver" routerLink="/">
        <app-icono nombre="volver" />
        {{ t('misGrupos') }}
      </a>

      <app-pestanas-grupo [id]="id()" [grado]="clave()" />

      <h1 tabindex="-1">{{ t('titulo') }}</h1>

      <div class="dia">
        <button
          class="boton-icono"
          type="button"
          [attr.aria-label]="texto('asistencia.diaAnterior')"
          (click)="irA(moverDia(dia(), -1))"
        >
          <app-icono nombre="volver" />
        </button>
        <div class="fecha">
          <p class="fecha-texto" aria-live="polite">{{ etiquetaDia() }}</p>
          <p class="dato-suave cifras">
            @if (unidad(); as u) {
              {{ u.nombre }}
              @if (u.estado !== 'abierto') {
                · {{ texto('asistencia.estado.' + u.estado) }}
              }
            } @else if (periodos().length) {
              {{ texto('asistencia.fueraDeUnidad.corto') }}
            }
          </p>
        </div>
        <button
          class="boton-icono"
          type="button"
          [attr.aria-label]="texto('asistencia.diaSiguiente')"
          (click)="irA(moverDia(dia(), 1))"
        >
          <app-icono nombre="siguiente" />
        </button>
        <label class="elegir">
          <span class="solo-lector">{{ texto('asistencia.elegirFecha') }}</span>
          <input type="date" [value]="dia()" (change)="elegir($event)" />
        </label>
      </div>

      @if (grupo()?.archivadoEn) {
        <p class="aviso aviso--pendiente">{{ t('archivado') }}</p>
      } @else if (unidad()?.estado === 'cerrado') {
        <p class="aviso aviso--pendiente">{{ t('cerrada') }}</p>
      }

      @if (error(); as codigo) {
        <div class="aviso aviso--error" role="alert">
          <p>{{ texto('errores.' + codigo) }}</p>
          <button class="boton boton--secundario" type="button" (click)="cargar()">
            {{ t('reintentar') }}
          </button>
        </div>
      } @else if (!listo()) {
        <div class="lista" role="status" [attr.aria-label]="t('cargando')">
          @for (i of [1, 2, 3, 4]; track i) {
            <span class="esqueleto fila-esqueleto" aria-hidden="true"></span>
          }
        </div>
      } @else if (!unidad()) {
        <section class="vacio" aria-labelledby="fuera-titulo">
          <h2 id="fuera-titulo">{{ texto('asistencia.fueraDeUnidad.titulo') }}</h2>
          <p class="dato-suave">{{ texto('asistencia.fueraDeUnidad.texto') }}</p>
          <button class="boton boton--secundario" type="button" (click)="irA(hoyDia)">
            {{ texto('asistencia.irAHoy') }}
          </button>
        </section>
      } @else if (activos().length === 0) {
        <section class="vacio" aria-labelledby="sin-alumnos">
          <h2 id="sin-alumnos">{{ texto('asistencia.sinAlumnos.titulo') }}</h2>
          <a class="boton" [routerLink]="['/grupos', id(), 'alumnos']">
            {{ texto('asistencia.sinAlumnos.accion') }}
          </a>
        </section>
      } @else {
        <div class="columnas">
          <div class="principal">
            <div class="valor solo-celular">
              <ng-container [ngTemplateOutlet]="valorActual" />
            </div>

            <div class="buscador" role="search">
              <label class="solo-lector" for="buscar-alumno">{{ t('buscar') }}</label>
              <app-icono class="lupa" nombre="persona" />
              <input
                id="buscar-alumno"
                type="search"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                enterkeyhint="done"
                [placeholder]="t('buscar')"
                [value]="busqueda()"
                aria-describedby="buscar-ayuda"
                (input)="busqueda.set(valor($event))"
                (keydown.enter)="enterEnBuscador($event)"
                (keydown.escape)="limpiar()"
              />
              @if (busqueda()) {
                <button
                  class="boton-icono limpiar"
                  type="button"
                  [attr.aria-label]="t('limpiar')"
                  (click)="limpiar()"
                >
                  <app-icono nombre="cerrar" />
                </button>
              }
            </div>
            <p id="buscar-ayuda" class="solo-lector">{{ t('buscarAyuda') }}</p>

            @if (filas().length === 0) {
              <p class="dato-suave sin-coincidencias">
                {{ t('sinCoincidencias', { texto: busqueda() }) }}
              </p>
            }

            <ol class="lista" [class.doble]="filas().length > 9" [attr.aria-label]="t('lista')">
              @for (f of filas(); track f.alumno.id) {
                <li [class.con-hoy]="f.hoy > 0" [class.con-negativa]="f.negativasHoy > 0">
                  <button
                    class="fila"
                    type="button"
                    [attr.data-alumno]="f.alumno.id"
                    [disabled]="soloLectura()"
                    [attr.aria-label]="t('dar', { alumno: nombre(f.alumno) })"
                    [attr.aria-describedby]="'cuenta-' + f.alumno.id"
                    (click)="dar(f)"
                  >
                    <span class="numero cifras" aria-hidden="true">{{ f.alumno.numeroLista }}</span>
                    <span class="nombre" aria-hidden="true"
                      ><span class="apellidos">{{ f.alumno.apellidos }}</span>
                      {{ f.alumno.nombres }}</span
                    >
                    <span class="cuentas" [id]="'cuenta-' + f.alumno.id">
                      @if (f.hoy > 0) {
                        <span class="hoy cifras">{{
                          f.hoy === 1 ? t('hoyCuenta.uno') : t('hoyCuenta.otros', { n: f.hoy })
                        }}</span>
                      }
                      @if (f.negativasHoy > 0) {
                        <span class="negativas-hoy cifras">{{
                          f.negativasHoy === 1
                            ? t('negativaCuenta.uno')
                            : t('negativaCuenta.otros', { n: f.negativasHoy })
                        }}</span>
                      }
                      @if (f.unidad > 0 || f.negativasUnidad > 0) {
                        <span class="unidad cifras">{{
                          t('unidadCuenta', {
                            n: f.unidad,
                            puntos: puntosDe(f.unidad, f.negativasUnidad),
                          })
                        }}</span>
                      }
                    </span>
                    <span class="sumar" aria-hidden="true"><app-icono nombre="mas" /></span>
                  </button>
                  @if (!soloLectura()) {
                    <div class="acciones-fila">
                      <button
                        class="accion accion--negativa"
                        type="button"
                        [attr.aria-label]="t('negativaA', { alumno: nombre(f.alumno) })"
                        (click)="abrirHoja(f.alumno, 'negativa')"
                      >
                        <app-icono nombre="menos" />
                      </button>
                      <button
                        class="accion"
                        type="button"
                        [attr.aria-label]="t('anotarA', { alumno: nombre(f.alumno) })"
                        (click)="abrirHoja(f.alumno, 'observacion')"
                      >
                        <app-icono nombre="nota" />
                      </button>
                    </div>
                  }
                </li>
              }
            </ol>
            <p class="solo-lector" role="status">{{ anuncio() }}</p>

            <div class="solo-celular resumen-celular">
              <ng-container [ngTemplateOutlet]="resumen" />
            </div>
          </div>

          <aside class="lateral solo-escritorio" aria-labelledby="resumen-titulo">
            <h2 id="resumen-titulo">{{ t('resumen') }}</h2>
            <ng-container [ngTemplateOutlet]="valorActual" />
            <ng-container [ngTemplateOutlet]="resumen" />
          </aside>
        </div>
      }

      <ng-template #valorActual>
        <p class="valor-texto">
          <span class="cifras">{{ t('valor', { valor: valorTexto() }) }}</span>
          <a class="enlace" [routerLink]="['/grupos', id(), 'ajustes']">{{
            t('cambiarEnConfiguracion')
          }}</a>
        </p>
      </ng-template>

      <ng-template #resumen>
        <dl class="conteo cifras">
          <div>
            <dt>{{ t('totalHoy') }}</dt>
            <dd>{{ totalHoy() }}</dd>
          </div>
          <div>
            <dt>{{ t('alumnosHoy') }}</dt>
            <dd>{{ alumnosHoy() }}</dd>
          </div>
          <div>
            <dt>{{ t('negativasHoy') }}</dt>
            <dd [class.hay-negativas]="negativasHoy() > 0">{{ negativasHoy() }}</dd>
          </div>
        </dl>
        <p class="dato-suave como-cuenta">{{ t('comoCuenta') }}</p>
      </ng-template>

      <app-hoja etiqueta="hoja-alumno-titulo" (cerrada)="alCerrarHoja()">
        @if (alumnoHoja(); as a) {
          <div class="hoja-alumno">
            <h2 id="hoja-alumno-titulo">
              <span class="cifras numero-hoja">{{ a.numeroLista }}</span>
              {{ a.apellidos }} {{ a.nombres }}
            </h2>

            <form class="anotar" (submit)="$event.preventDefault(); guardarHoja()" novalidate>
              <fieldset class="modo">
                <legend class="solo-lector">{{ t('hoja.queAnotar') }}</legend>
                <label class="opcion opcion--negativa">
                  <input
                    type="radio"
                    name="modo-hoja"
                    value="negativa"
                    [checked]="modo() === 'negativa'"
                    (change)="cambiarModo('negativa')"
                  />
                  <app-icono nombre="menos" />
                  {{ t('hoja.negativa') }}
                </label>
                <label class="opcion">
                  <input
                    type="radio"
                    name="modo-hoja"
                    value="observacion"
                    [checked]="modo() === 'observacion'"
                    (change)="cambiarModo('observacion')"
                  />
                  <app-icono nombre="nota" />
                  {{ t('hoja.observacion') }}
                </label>
              </fieldset>

              <div class="campo">
                <label for="texto-hoja">{{
                  modo() === 'negativa' ? t('hoja.textoNegativa') : t('hoja.textoObservacion')
                }}</label>
                <textarea
                  id="texto-hoja"
                  rows="3"
                  [attr.maxlength]="longitud"
                  [value]="textoHoja()"
                  (input)="textoHoja.set(valor($event))"
                  [attr.aria-invalid]="intentoHoja() && !textoHoja().trim()"
                  [attr.aria-describedby]="
                    intentoHoja() && !textoHoja().trim() ? 'hoja-error hoja-ayuda' : 'hoja-ayuda'
                  "
                ></textarea>
                <p id="hoja-ayuda" class="ayuda dato-suave">
                  {{
                    modo() === 'negativa'
                      ? t('hoja.ayudaNegativa', { valor: valorTexto() })
                      : t('hoja.ayudaObservacion')
                  }}
                </p>
                @if (intentoHoja() && !textoHoja().trim()) {
                  <p id="hoja-error" class="error" role="alert">
                    {{
                      modo() === 'negativa'
                        ? t('hoja.requeridaNegativa')
                        : t('hoja.requeridaObservacion')
                    }}
                  </p>
                }
              </div>

              <button class="boton" [class.boton--peligro]="modo() === 'negativa'" type="submit">
                {{
                  modo() === 'negativa' ? t('hoja.guardarNegativa') : t('hoja.guardarObservacion')
                }}
              </button>
            </form>

            @if (registrosHoja().length) {
              <section class="hoy-alumno" aria-labelledby="hoy-alumno-titulo">
                <h3 id="hoy-alumno-titulo">{{ t('hoja.hoy') }}</h3>
                <ol>
                  @for (r of registrosHoja(); track r.id) {
                    <li [class.negativa]="r.negativa">
                      <div class="registro">
                        <span class="tipo">{{
                          r.negativa ? t('hoja.unaNegativa') : t('hoja.unaParticipacion')
                        }}</span>
                        @if (r.observacion) {
                          <span class="observacion">{{ r.observacion }}</span>
                        }
                        @if (r.pendiente) {
                          <span class="dato-suave pendiente-envio">{{ t('hoja.porEnviar') }}</span>
                        }
                      </div>
                      <button
                        class="enlace quitar"
                        type="button"
                        [attr.aria-label]="
                          r.negativa ? t('hoja.quitarNegativa') : t('hoja.quitarParticipacion')
                        "
                        (click)="quitar(r)"
                      >
                        {{ t('hoja.quitar') }}
                      </button>
                    </li>
                  }
                </ol>
              </section>
            }

            <a class="enlace ver-ficha" [routerLink]="['/alumnos', a.id]">{{
              t('hoja.verFicha')
            }}</a>
          </div>
        }
      </app-hoja>
    </div>
  `,
  styles: `
    :host {
      display: block;
      container-type: inline-size;
    }

    .dia {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto auto;
      align-items: center;
      gap: var(--espacio-2);
      padding: var(--espacio-2);
      border-radius: var(--radio-lg);
      background: var(--color-superficie-hundida);
    }

    .fecha {
      display: grid;
      gap: var(--espacio-1);
      text-align: center;
    }

    .fecha-texto {
      font-weight: var(--peso-fuerte);
    }

    .fecha .dato-suave {
      font-size: var(--texto-sm);
    }

    .elegir input {
      inline-size: var(--tactil-minimo);
      min-block-size: var(--tactil-minimo);
      padding: 0;
      border: 0;
      border-radius: var(--radio-md);
      background: var(--color-superficie);
      color: transparent;
      font: inherit;
      cursor: pointer;
    }

    .elegir input::-webkit-datetime-edit {
      display: none;
    }

    .elegir input::-webkit-calendar-picker-indicator {
      margin: auto;
      cursor: pointer;
    }

    .elegir input:focus-visible {
      box-shadow: var(--foco);
      outline: none;
    }

    @media (min-width: 48rem) {
      .dia {
        max-inline-size: 36rem;
      }
    }

    @container (max-width: 24rem) {
      .dia {
        grid-template-columns: auto auto 1fr auto;
      }

      .fecha {
        grid-column: 1 / -1;
        grid-row: 1;
      }

      .elegir {
        grid-column: 4;
        justify-self: end;
      }
    }

    .principal {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      align-content: start;
      gap: var(--espacio-4);
    }

    .valor-texto {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--espacio-1) var(--espacio-3);
      font-weight: var(--peso-medio);
    }

    /* El buscador se queda arriba al bajar por la lista: en clase se busca una y otra vez. */
    .buscador {
      position: sticky;
      top: 0;
      z-index: 1;
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      gap: var(--espacio-2);
      padding-inline: var(--espacio-3) var(--espacio-1);
      border-radius: var(--radio-lg);
      background: var(--color-superficie-hundida);
      box-shadow: 0 0 0 var(--espacio-2) var(--color-fondo);
    }

    .buscador:focus-within {
      background: var(--color-superficie);
      box-shadow:
        0 0 0 var(--espacio-2) var(--color-fondo),
        var(--foco);
    }

    .lupa {
      color: var(--color-texto-suave);
    }

    .buscador input {
      min-block-size: 3rem;
      inline-size: 100%;
      padding: 0;
      border: 0;
      background: transparent;
      color: inherit;
      /* 16 px o más: iOS no acerca la página al enfocar. */
      font: inherit;
      font-size: max(1rem, var(--texto-md, 1rem));
      outline: none;
    }

    .buscador input::-webkit-search-cancel-button {
      display: none;
    }

    .buscador:not(:has(.limpiar)) {
      padding-inline-end: var(--espacio-3);
    }

    .sin-coincidencias {
      padding: var(--espacio-2) 0;
    }

    .lista {
      display: grid;
      margin: 0;
      padding: 0;
      list-style: none;
      border-top: 1px solid var(--color-divisoria);
    }

    .lista > li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: stretch;
      border-bottom: 1px solid var(--color-divisoria);
      /* Cada renglón mide su propio ancho: en dos columnas también se acomoda. */
      container: fila / inline-size;
    }

    /* Quien ya participó hoy se distingue por el fondo del grado (DESIGN.md: el grado tiñe su pantalla). Sin
       transición: sumar es una acción repetida y no se anima (docs/reglas/07). */
    .lista > li.con-hoy {
      background: var(--grado-tinte);
    }

    @media (min-width: 75rem) {
      .lista.doble {
        display: block;
        columns: 2;
        column-gap: var(--espacio-6);
      }

      .lista.doble > li {
        break-inside: avoid;
      }
    }

    /* La fila entera suma; el número cambia sin animación (reglas/07: acción repetida). */
    .fila {
      display: grid;
      grid-template-columns: 2ch minmax(0, 1fr) auto auto;
      align-items: center;
      gap: var(--espacio-3);
      inline-size: 100%;
      min-block-size: 3.5rem;
      padding: var(--espacio-2) var(--espacio-3);
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: start;
      cursor: pointer;
      touch-action: manipulation;
      user-select: none;
      -webkit-tap-highlight-color: transparent;
    }

    .fila:disabled {
      cursor: default;
    }

    .fila:focus-visible,
    .accion:focus-visible {
      position: relative;
      box-shadow: var(--foco);
      outline: none;
    }

    .numero {
      color: var(--color-texto-suave);
      text-align: end;
    }

    .nombre {
      overflow-wrap: break-word;
    }

    .apellidos {
      font-weight: var(--peso-medio);
    }

    .cuentas {
      display: grid;
      justify-items: end;
      gap: 0.125rem;
      text-align: end;
    }

    .hoy {
      min-inline-size: 4.5rem;
      padding: var(--espacio-1) var(--espacio-3);
      border-radius: var(--radio-pleno);
      background: var(--grado);
      color: var(--color-sobre-grado);
      font-size: var(--texto-sm);
      font-weight: var(--peso-fuerte);
      text-align: center;
    }

    .unidad {
      color: var(--color-texto-suave);
      font-size: var(--texto-xs);
    }

    .sumar {
      display: grid;
      place-items: center;
      inline-size: 2.25rem;
      block-size: 2.25rem;
      border-radius: var(--radio-pleno);
      background: var(--color-superficie);
      color: var(--grado-tinta);
    }

    .fila:disabled .sumar {
      visibility: hidden;
    }

    .fila:not(:disabled):active .sumar {
      background: var(--grado);
      color: var(--color-sobre-grado);
    }

    .acciones-fila {
      display: flex;
      align-items: stretch;
      border-inline-start: 1px solid var(--color-divisoria);
    }

    /* Más grandes que el mínimo táctil: en clase se tocan con prisa y con una mano. */
    .accion {
      display: grid;
      place-items: center;
      min-inline-size: 3rem;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--color-texto-suave);
      font: inherit;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }

    .accion--negativa {
      color: var(--color-peligro-tinta);
    }

    .accion:active {
      background: var(--color-superficie-hundida);
    }

    .accion--negativa:active {
      background: var(--color-peligro-tinte);
    }

    .negativas-hoy {
      padding: var(--espacio-1) var(--espacio-3);
      border-radius: var(--radio-pleno);
      background: var(--color-peligro-tinte);
      color: var(--color-peligro-tinta);
      font-size: var(--texto-sm);
      font-weight: var(--peso-fuerte);
      text-align: center;
    }

    @media (hover: hover) and (pointer: fine) {
      .fila:not(:disabled):hover {
        background: var(--color-superficie-hundida);
      }

      .accion:hover {
        background: var(--color-superficie-hundida);
        color: var(--color-texto);
      }

      .accion--negativa:hover {
        background: var(--color-peligro-tinte);
        color: var(--color-peligro-tinta);
      }
    }

    /* Angosto o con texto grande: el conteo baja de renglón. */
    @container fila (max-width: 30rem) {
      .fila {
        grid-template-columns: 2ch minmax(0, 1fr) auto;
      }

      .cuentas {
        grid-column: 2;
        grid-row: 2;
        justify-items: start;
        text-align: start;
      }

      .sumar {
        grid-column: 3;
        grid-row: 1 / span 2;
      }
    }

    .conteo {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--espacio-3);
      margin: 0;
    }

    .conteo div {
      display: grid;
      gap: var(--espacio-1);
    }

    .conteo dt {
      color: var(--color-texto-suave);
      font-size: var(--texto-xs);
    }

    .conteo dd {
      margin: 0;
      font-size: var(--texto-lg);
      font-weight: var(--peso-fuerte);
    }

    .conteo dd.hay-negativas {
      color: var(--color-peligro-tinta);
    }

    .como-cuenta {
      font-size: var(--texto-sm);
    }

    .resumen-celular {
      display: grid;
      gap: var(--espacio-3);
    }

    button.enlace {
      min-block-size: var(--tactil-minimo);
      padding: 0;
      border: 0;
      background: none;
      font: inherit;
      cursor: pointer;
    }

    .hoja-alumno {
      display: grid;
      gap: var(--espacio-5);
    }

    .hoja-alumno h2 {
      display: flex;
      gap: var(--espacio-2);
      padding-inline-end: var(--tactil-minimo);
      font-size: var(--texto-lg);
    }

    .numero-hoja {
      color: var(--color-texto-suave);
      font-weight: var(--peso-medio);
    }

    .anotar {
      display: grid;
      gap: var(--espacio-4);
    }

    .modo {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--espacio-2);
      margin: 0;
      padding: 0;
      border: 0;
    }

    .opcion {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--espacio-2);
      min-block-size: 3rem;
      padding: var(--espacio-2) var(--espacio-3);
      border: 1px solid var(--color-divisoria);
      border-radius: var(--radio-md);
      font-weight: var(--peso-medio);
      text-align: center;
      cursor: pointer;
    }

    .opcion input {
      position: absolute;
      opacity: 0;
      pointer-events: none;
    }

    .opcion:has(input:checked) {
      border-color: var(--color-accion);
      background: var(--color-accion-tinte);
      color: var(--color-accion-tinta);
    }

    .opcion--negativa:has(input:checked) {
      border-color: var(--color-peligro);
      background: var(--color-peligro-tinte);
      color: var(--color-peligro-tinta);
    }

    .opcion:has(input:focus-visible) {
      box-shadow: var(--foco);
    }

    .anotar textarea {
      /* 16 px o más: iOS no acerca la página al enfocar. */
      font-size: max(1rem, var(--texto-md, 1rem));
    }

    .anotar .boton {
      justify-self: stretch;
    }

    .hoy-alumno {
      display: grid;
      gap: var(--espacio-2);
    }

    .hoy-alumno h3 {
      font-size: var(--texto-md);
    }

    .hoy-alumno ol {
      margin: 0;
      padding: 0;
      list-style: none;
      border-top: 1px solid var(--color-divisoria);
    }

    .hoy-alumno li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: var(--espacio-3);
      padding-block: var(--espacio-2);
      border-bottom: 1px solid var(--color-divisoria);
    }

    .registro {
      display: grid;
      gap: 0.125rem;
    }

    .tipo {
      font-weight: var(--peso-medio);
    }

    .hoy-alumno li.negativa .tipo {
      color: var(--color-peligro-tinta);
    }

    .observacion {
      overflow-wrap: anywhere;
    }

    .pendiente-envio {
      font-size: var(--texto-xs);
    }

    .quitar {
      color: var(--color-peligro-tinta);
    }

    .ver-ficha {
      justify-self: start;
    }

    .vacio {
      display: grid;
      justify-items: start;
      gap: var(--espacio-3);
    }

    .vacio h2 {
      font-size: var(--texto-lg);
    }

    .fila-esqueleto {
      inline-size: 100%;
      block-size: 3.5rem;
      margin-block-end: var(--espacio-1);
    }
  `,
})
export class ParticipacionesDia implements OnInit {
  private readonly servicio = inject(ParticipacionesService);
  private readonly i18n = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly avisos = inject(AvisosService);
  private readonly pintarPortada = controlarPortada();
  private readonly enfocar = crearEnfoque();
  private leyendo: string | null = null;
  /** La fila que abrió la hoja: el foco vuelve a ella al cerrarla. */
  private origenHoja: string | null = null;
  protected readonly moverDia = moverDia;
  protected readonly hoyDia = hoy();
  protected readonly longitud = LONGITUD_OBSERVACION;

  readonly id = input.required<string>();
  /** El día (?fecha=2026-10-17); sin él, hoy. */
  readonly fecha = input<string>();

  private readonly hoja = viewChild.required(Hoja);
  protected readonly grupo = signal<GrupoDto | null>(null);
  protected readonly periodos = signal<readonly PeriodoDto[]>([]);
  protected readonly alumnos = signal<readonly AlumnoMatrizDto[] | null>(null);
  private readonly servidor = signal<{ unidad: string; lista: ParticipacionDto[] } | null>(null);
  private readonly pendientes = signal<readonly ParticipacionEnCola[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly anuncio = signal('');
  protected readonly busqueda = signal('');
  protected readonly alumnoHoja = signal<AlumnoMatrizDto | null>(null);
  protected readonly modo = signal<ModoHoja>('negativa');
  protected readonly textoHoja = signal('');
  protected readonly intentoHoja = signal(false);

  protected readonly dia = computed(() => {
    const f = this.fecha();
    return f && /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : this.hoyDia;
  });
  protected readonly clave = computed(() => {
    const g = this.grupo();
    return g ? claveGrado(g.nivel, g.grado) : undefined;
  });
  /** RN-122: la unidad que contiene el día. */
  protected readonly unidad = computed(() =>
    this.periodos().find((p) => p.inicio <= this.dia() && this.dia() <= p.fin),
  );
  /** RN-125: con el grupo archivado o la unidad cerrada no se dan ni se quitan. */
  protected readonly soloLectura = computed(
    () => !!this.grupo()?.archivadoEn || this.unidad()?.estado === 'cerrado',
  );
  protected readonly listo = computed(() => {
    if (!this.grupo() || !this.alumnos()) {
      return false;
    }
    const u = this.unidad();
    return !u || this.servidor()?.unidad === u.id;
  });
  protected readonly activos = computed(() => this.alumnos()?.filter((a) => !a.dadoDeBaja) ?? []);
  protected readonly valorTexto = computed(() =>
    Number(this.grupo()?.valorParticipacion ?? 0.1).toFixed(2),
  );
  /** Las de la unidad con lo que falta enviar encima (RF-111). */
  private readonly visibles = computed(() => {
    const u = this.unidad();
    const s = this.servidor();
    const enUnidad = (f: string): boolean => !!u && u.inicio <= f && f <= u.fin;
    return conPendientes(
      s && u && s.unidad === u.id ? s.lista : [],
      this.pendientes().filter((p) => enUnidad(p.fecha)),
    );
  });
  private readonly delDia = computed(() => contar(this.visibles(), this.dia()));
  private readonly deUnidad = computed(() => contar(this.visibles()));
  private readonly negativasDelDia = computed(() => contar(this.visibles(), this.dia(), true));
  private readonly negativasDeUnidad = computed(() => contar(this.visibles(), undefined, true));
  protected readonly filas = computed<FilaParticipacion[]>(() => {
    const hoyCuenta = this.delDia();
    const unidadCuenta = this.deUnidad();
    const negativasHoy = this.negativasDelDia();
    const negativasUnidad = this.negativasDeUnidad();
    return buscar(this.activos(), this.busqueda()).map((alumno) => ({
      alumno,
      hoy: hoyCuenta.get(alumno.id) ?? 0,
      unidad: unidadCuenta.get(alumno.id) ?? 0,
      negativasHoy: negativasHoy.get(alumno.id) ?? 0,
      negativasUnidad: negativasUnidad.get(alumno.id) ?? 0,
    }));
  });
  protected readonly totalHoy = computed(() =>
    [...this.delDia().values()].reduce((a, b) => a + b, 0),
  );
  protected readonly alumnosHoy = computed(() => this.delDia().size);
  protected readonly negativasHoy = computed(() =>
    [...this.negativasDelDia().values()].reduce((a, b) => a + b, 0),
  );
  /** Lo del día del alumno de la hoja, para quitar lo que se dio por error. */
  protected readonly registrosHoja = computed(() => {
    const a = this.alumnoHoja();
    return a ? delAlumnoEnElDia(this.visibles(), a.id, this.dia()) : [];
  });
  protected readonly etiquetaDia = computed(() => {
    const texto = diaLargo(this.dia());
    return this.dia() === this.hoyDia
      ? this.i18n.translate('asistencia.hoy', { dia: texto.toLowerCase() })
      : texto;
  });

  constructor() {
    effect(() => {
      const u = this.unidad();
      if (u && this.grupo()) {
        untracked(() => void this.cargarUnidad(u));
      }
    });
    const dejar = this.servicio.alEnviar(({ pendiente, codigo }) => {
      if (pendiente.grupoId !== this.id()) {
        return;
      }
      this.pendientes.update((l) => l.filter((p) => p.id !== pendiente.id));
      const s = this.servidor();
      if (s && !codigo) {
        const lista =
          pendiente.operacion === 'dar'
            ? [
                ...s.lista.filter((p) => p.id !== pendiente.id),
                {
                  id: pendiente.id,
                  alumnoId: pendiente.alumnoId,
                  fecha: pendiente.fecha,
                  negativa: !!pendiente.negativa,
                  observacion: pendiente.observacion ?? null,
                },
              ]
            : s.lista.filter((p) => p.id !== pendiente.id);
        this.servidor.set({ unidad: s.unidad, lista });
      }
      if (codigo) {
        this.avisos.mostrar(this.texto('errores.' + codigo), 'error');
      }
    });
    inject(DestroyRef).onDestroy(dejar);
  }

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  protected async cargar(): Promise<void> {
    this.error.set(null);
    try {
      const [grupo, periodos, alumnos, pendientes] = await Promise.all([
        this.servicio.grupo(this.id()),
        this.servicio.periodos(this.id()),
        this.servicio.alumnos(this.id()),
        this.servicio.pendientes(this.id()),
      ]);
      this.pintarPortada(portadaDeGrupo(grupo));
      this.periodos.set(periodos);
      this.alumnos.set(alumnos);
      this.pendientes.set(pendientes);
      this.grupo.set(grupo);
    } catch (e) {
      this.error.set(codigoDeError(e));
    }
  }

  private async cargarUnidad(unidad: PeriodoDto): Promise<void> {
    if (this.leyendo === unidad.id || this.servidor()?.unidad === unidad.id) {
      return;
    }
    this.leyendo = unidad.id;
    try {
      const lista = await this.servicio.participaciones(this.id(), unidad);
      this.servidor.set({ unidad: unidad.id, lista });
    } catch (e) {
      this.error.set(codigoDeError(e));
    } finally {
      this.leyendo = null;
    }
  }

  protected texto(clave: string): string {
    return this.i18n.translate(clave);
  }

  protected valor(evento: Event): string {
    return (evento.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  protected nombre(a: AlumnoMatrizDto): string {
    return `${a.numeroLista}, ${a.apellidos} ${a.nombres}`;
  }

  /** RN-131: los puntos de la unidad ya con las negativas restadas. */
  protected puntosDe(positivas: number, negativas: number): string {
    return puntosNetos(positivas, negativas, this.grupo()?.valorParticipacion ?? '0.10');
  }

  protected irA(fecha: string): void {
    void this.router.navigate([], {
      queryParams: { fecha: fecha === this.hoyDia ? null : fecha },
      replaceUrl: true,
    });
  }

  protected elegir(evento: Event): void {
    const valor = this.valor(evento);
    if (valor) {
      this.irA(valor);
    }
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.enfocar('#buscar-alumno');
  }

  /** En computadora: escribir y Enter suma una al único alumno que coincide, y deja el buscador listo para otro. */
  protected enterEnBuscador(evento: Event): void {
    evento.preventDefault();
    const filas = this.filas();
    if (filas.length === 1 && this.busqueda().trim()) {
      void this.dar(filas[0]).then(() => this.busqueda.set(''));
    }
  }

  /** RF-110: primero en pantalla y en el dispositivo; la cola la manda cuando hay red. */
  protected async dar(fila: FilaParticipacion): Promise<void> {
    if (await this.encolar(fila.alumno)) {
      this.anuncio.set(
        this.i18n.translate('participaciones.anuncioDar', {
          alumno: `${fila.alumno.apellidos} ${fila.alumno.nombres}`,
          n: fila.hoy + 1,
        }),
      );
    }
  }

  /** Crea la participación en pantalla y en la cola; si no se pudo guardar en el dispositivo, la deshace. */
  private async encolar(alumno: AlumnoMatrizDto, observacion?: string): Promise<boolean> {
    if (this.soloLectura() || !this.unidad()) {
      return false;
    }
    const provisional: ParticipacionEnCola = {
      id: crypto.randomUUID(),
      grupoId: this.id(),
      alumnoId: alumno.id,
      fecha: this.dia(),
      creado: Date.now(),
      operacion: 'dar',
      ...(observacion !== undefined ? { negativa: true, observacion } : {}),
    };
    this.pendientes.update((l) => [...l, provisional]);
    try {
      await this.servicio.dar(
        provisional.grupoId,
        provisional.alumnoId,
        provisional.fecha,
        provisional.id,
        observacion,
      );
      return true;
    } catch {
      this.pendientes.update((l) => l.filter((p) => p.id !== provisional.id));
      this.avisos.mostrar(this.texto('participaciones.sinGuardar'), 'error');
      return false;
    }
  }

  protected abrirHoja(alumno: AlumnoMatrizDto, modo: ModoHoja): void {
    this.origenHoja = alumno.id;
    this.alumnoHoja.set(alumno);
    this.modo.set(modo);
    this.textoHoja.set('');
    this.intentoHoja.set(false);
    this.hoja().abrir();
    this.enfocar('#texto-hoja');
  }

  protected cambiarModo(modo: ModoHoja): void {
    this.modo.set(modo);
    this.intentoHoja.set(false);
  }

  protected alCerrarHoja(): void {
    const origen = this.origenHoja;
    this.alumnoHoja.set(null);
    this.origenHoja = null;
    if (origen) {
      this.enfocar(`button.fila[data-alumno="${origen}"]`);
    }
  }

  /**
   * RN-131: la negativa exige su observación y se guarda como participación (con su nota de conducta). La
   * observación suelta es una nota del alumno en la unidad del día. Las dos funcionan sin conexión.
   */
  protected async guardarHoja(): Promise<void> {
    this.intentoHoja.set(true);
    const alumno = this.alumnoHoja();
    const unidad = this.unidad();
    const texto = this.textoHoja().trim();
    if (!alumno || !unidad || this.soloLectura()) {
      return;
    }
    if (!texto) {
      this.enfocar('#texto-hoja');
      return;
    }
    const nombre = `${alumno.apellidos} ${alumno.nombres}`;
    if (this.modo() === 'negativa') {
      if (!(await this.encolar(alumno, texto))) {
        return;
      }
      this.avisos.mostrar(
        this.i18n.translate('participaciones.hoja.negativaLista', { alumno: nombre }),
      );
    } else {
      try {
        await this.servicio.anotar(alumno.id, {
          id: crypto.randomUUID(),
          periodoId: unidad.id,
          texto,
          etiqueta: null,
          fecha: this.dia(),
        });
      } catch {
        this.avisos.mostrar(this.texto('participaciones.sinGuardar'), 'error');
        return;
      }
      this.avisos.mostrar(
        this.i18n.translate('participaciones.hoja.observacionLista', { alumno: nombre }),
      );
    }
    this.hoja().cerrar();
  }

  /** Quita una del día; si aún no se enviaba, solo sale de la cola. Una negativa se lleva su observación. */
  protected async quitar(registro: ParticipacionVisible): Promise<void> {
    if (this.soloLectura()) {
      return;
    }
    const antes = this.pendientes();
    this.pendientes.update((l) =>
      registro.pendiente
        ? l.filter((p) => p.id !== registro.id)
        : [
            ...l,
            {
              id: registro.id,
              grupoId: this.id(),
              alumnoId: registro.alumnoId,
              fecha: registro.fecha,
              creado: Date.now(),
              operacion: 'quitar' as const,
            },
          ],
    );
    this.anuncio.set(
      this.texto(
        registro.negativa
          ? 'participaciones.hoja.anuncioQuitarNegativa'
          : 'participaciones.hoja.anuncioQuitar',
      ),
    );
    if (this.registrosHoja().length === 0) {
      this.enfocar('#texto-hoja');
    }
    try {
      await this.servicio.quitar({
        id: registro.id,
        grupoId: this.id(),
        alumnoId: registro.alumnoId,
        fecha: registro.fecha,
      });
    } catch {
      this.pendientes.set(antes);
      this.avisos.mostrar(this.texto('participaciones.sinGuardar'), 'error');
    }
  }
}
