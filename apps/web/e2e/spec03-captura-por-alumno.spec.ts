import { Page, expect, test } from '@playwright/test';
import { NOMBRES as NOMBRES_CIERRE, aprobarTodas, cerrarYGenerar, grupoCalificado } from './cierre';
import { sinFallasDeAccesibilidad } from './cuenta';
import { crearCicloYGrupo, docenteVerificado } from './grupos';
import { activarPro } from './planes';

const NOMBRES = ['Cruz Ortiz Leonardo', 'Díaz Vega Camila', 'Flores Rojas Regina'];

const teclado = (page: Page) =>
  page.getByRole('group', { name: 'Teclado rápido' }).locator('visible=true');
const celdas = (page: Page) => page.locator('ol.actividades li.fila');
const elegido = (page: Page) => page.getByRole('combobox', { name: 'Alumno' });

/** Grupo con 3 alumnos y los rubros dados ([tipo, peso, forma]); termina en Calificaciones. */
async function grupoConRubros(
  page: Page,
  rubros: [string, string, 'Con número' | 'Cumplió ✓ / ✗'][],
  criterios?: [string, string][],
): Promise<string> {
  await crearCicloYGrupo(page);
  const grupo = new URL(page.url()).pathname.replace(/\/alumnos$/, '');
  await page.goto(grupo + '/importar?origen=texto');
  await page.getByLabel('Lista de alumnos').fill(NOMBRES.join('\n'));
  await page.getByRole('button', { name: 'Ver cómo queda' }).click();
  await page.getByRole('button', { name: `Importar ${NOMBRES.length} alumnos` }).click();
  await expect(page.getByText(`Se importaron ${NOMBRES.length} alumnos.`)).toBeVisible();
  await page.goto(grupo);
  await page.getByRole('link', { name: 'Crear rubros' }).click();
  for (const [i, [tipo, peso, forma]] of rubros.entries()) {
    await page.getByRole('button', { name: 'Agregar rubro' }).first().click();
    const bloque = page.locator('section.bloque').nth(i);
    await bloque.getByLabel('Tipo').selectOption({ label: tipo });
    await bloque.getByLabel('Peso', { exact: true }).fill(peso);
    await bloque.getByRole('radio', { name: forma }).check();
    if (criterios && i === 0) {
      await bloque.getByLabel('Calificar por criterios').check();
      for (const [j, [nombre, p]] of criterios.entries()) {
        if (j >= 2) {
          await bloque.getByRole('button', { name: 'Agregar criterio' }).click();
        }
        await bloque.getByRole('textbox', { name: `Criterio ${j + 1}`, exact: true }).fill(nombre);
        await bloque.locator('.criterio').nth(j).getByLabel('Peso', { exact: true }).fill(p);
      }
    }
  }
  await page.getByRole('button', { name: 'Guardar rubros' }).click();
  await expect(page).toHaveURL(new RegExp(`${grupo}\\?unidad=`));
  return grupo;
}

/** Crea `cantidad` actividades del rubro sin capturarlas; termina en Calificaciones. */
async function actividades(
  page: Page,
  grupo: string,
  rubro: string,
  cantidad: number,
  modo?: 'Por equipo',
): Promise<void> {
  for (let i = 0; i < cantidad; i++) {
    await page.goto(grupo);
    await page.getByRole('button', { name: 'Nueva actividad' }).first().click();
    await page.getByLabel('Rubro').selectOption({ label: rubro });
    if (modo) {
      await page.getByRole('radio', { name: modo }).check();
    }
    await page.getByRole('button', { name: 'Crear y capturar' }).click();
    await expect(page.getByRole('group', { name: 'Teclado rápido' }).first()).toBeVisible();
  }
  await page.goto(grupo);
}

async function abrirPorAlumno(page: Page, rubro: string): Promise<void> {
  await page.getByRole('link', { name: `Capturar ${rubro} por alumno` }).click();
  await expect(page.getByRole('heading', { level: 1, name: rubro })).toBeVisible();
}

test.describe('SPEC-03: captura por alumno (RF-112)', () => {
  test('RN-127: las 15 actividades de un alumno se capturan de un jalón y se pasa al siguiente alumno', async ({
    page,
    request,
  }, info) => {
    test.setTimeout(150_000);
    await docenteVerificado(page, request);
    const grupo = await grupoConRubros(page, [['Actividades', '100', 'Con número']]);
    await actividades(page, grupo, 'Actividades', 15);
    await activarPro(page, grupo);
    await page.goto(grupo);
    await abrirPorAlumno(page, 'Actividades');

    await expect(elegido(page)).toHaveValue(/.+/);
    await expect(elegido(page).locator('option:checked')).toHaveText(/^1\. Cruz Ortiz/);
    await expect(celdas(page)).toHaveCount(15);
    await expect(page.getByText('0 de 15 actividades capturadas')).toBeVisible();
    await sinFallasDeAccesibilidad(page);

    // Con el teclado rápido: diez 9 y cinco 7 dan un promedio de 8.33 en el rubro.
    for (let k = 0; k < 15; k++) {
      await teclado(page)
        .getByRole('button', { name: k < 10 ? '9' : '7', exact: true })
        .click();
    }
    await expect(page.getByText('15 de 15 actividades capturadas')).toBeVisible();
    await expect(page.locator('.valor-promedio')).toHaveText('8.33');
    await expect(teclado(page).getByText(/^Todas capturadas\./)).toBeVisible();

    // "Siguiente alumno" cambia al 2 sin salir de la pantalla.
    await page.getByRole('button', { name: /^Siguiente alumno/ }).click();
    await expect(elegido(page).locator('option:checked')).toHaveText(/^2\. Díaz Vega/);
    await expect(page.getByText('0 de 15 actividades capturadas')).toBeVisible();
    await expect(page).toHaveURL(/alumno=/);

    if (info.project.name === 'escritorio') {
      // Con el teclado de la computadora: Enter avanza y tras la última el foco queda en "Siguiente alumno".
      const primera = celdas(page).first().locator('input.celda');
      await primera.click();
      for (let k = 0; k < 15; k++) {
        await page.keyboard.type(k === 0 ? 'NE' : '10');
        await page.keyboard.press('Enter');
      }
      const siguiente = page.getByRole('button', { name: /^Siguiente alumno/ });
      await expect(siguiente).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(elegido(page).locator('option:checked')).toHaveText(/^3\. Flores Rojas/);
      await expect(celdas(page).first().locator('input.celda')).toBeFocused();
      await expect(page.getByText('Es el último alumno de la lista.')).toBeVisible();

      // Lo capturado por alumno es lo mismo que ve la vista por actividad.
      await expect(
        page.locator('app-indicador-sincronizacion').getByText('Guardado', { exact: true }),
      ).toBeVisible();
      await page.goto(grupo);
      await page.getByRole('link', { name: /Actividades 1\b/ }).click();
      await expect(page.getByLabel(/^Calificación de 1\./)).toHaveValue('9');
      await expect(page.getByLabel(/^Calificación de 2\./)).toHaveValue('NE');
    }
  });

  test('RN-128: cumplimiento y criterios usan su propia captura', async ({ page, request }) => {
    test.setTimeout(120_000);
    await docenteVerificado(page, request);
    const grupo = await grupoConRubros(
      page,
      [
        ['Exposición', '50', 'Con número'],
        ['Tareas', '50', 'Cumplió ✓ / ✗'],
      ],
      [
        ['Información', '40'],
        ['Presentación', '30'],
        ['Dominio del tema', '30'],
      ],
    );
    await actividades(page, grupo, 'Tareas', 2);
    await actividades(page, grupo, 'Exposición', 1);

    await abrirPorAlumno(page, 'Tareas');
    await celdas(page).first().getByRole('button', { name: 'Cumplió', exact: true }).click();
    await expect(
      celdas(page).first().getByRole('button', { name: 'Cumplió', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('1 de 2 actividades capturadas')).toBeVisible();
    await sinFallasDeAccesibilidad(page);

    await page.getByRole('link', { name: 'Calificaciones' }).first().click();
    await abrirPorAlumno(page, 'Exposición');
    const fila = celdas(page).first();
    await fila.getByLabel('Información').click();
    for (const n of ['9', '8', '10']) {
      await teclado(page).getByRole('button', { name: n, exact: true }).click();
    }
    await expect(fila.locator('.valor-resultado')).toHaveText('9.00');
    await sinFallasDeAccesibilidad(page);
  });

  test('RN-129: por equipo, capturar a un integrante lo ajusta y "Usar la del equipo" lo regresa', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await docenteVerificado(page, request);
    const grupo = await grupoConRubros(page, [['Proyecto', '100', 'Con número']]);
    await page.goto(grupo + '/equipos');
    await page.getByRole('button', { name: 'Nuevo equipo' }).first().click();
    for (let i = 0; i < 2; i++) {
      await page.locator('.sin-equipo [data-alumno]').first().click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /^Equipo 1/ })
        .click();
    }
    await page.getByRole('button', { name: 'Guardar equipos' }).locator('visible=true').click();
    await expect(page.getByText('Equipos guardados.')).toBeVisible();

    await actividades(page, grupo, 'Proyecto', 0);
    await page.getByRole('button', { name: 'Nueva actividad' }).first().click();
    await page.getByLabel('Rubro').selectOption({ label: 'Proyecto' });
    await page.getByRole('radio', { name: 'Por equipo' }).check();
    await page.getByRole('button', { name: 'Crear y capturar' }).click();
    await teclado(page).getByRole('button', { name: '9', exact: true }).click();
    await expect(page.locator('li.integrante .valor-integrante')).toHaveText(['9', '9']);

    await page.getByRole('link', { name: 'Calificaciones' }).first().click();
    await abrirPorAlumno(page, 'Proyecto');
    const fila = celdas(page).first();
    await expect(fila.locator('input.celda')).toHaveValue('9');
    await expect(fila.getByText(/Calificación del equipo Equipo 1/)).toBeVisible();
    await fila.locator('input.celda').fill('7');
    await fila.locator('input.celda').press('Enter');
    await expect(fila.getByText(/^Ajustado/)).toBeVisible();
    await sinFallasDeAccesibilidad(page);

    await page.getByRole('button', { name: /^Siguiente alumno/ }).click();
    await expect(celdas(page).first().locator('input.celda')).toHaveValue('9');
    await page.getByRole('button', { name: 'Alumno anterior' }).click();
    await celdas(page).first().getByRole('button', { name: 'Usar la del equipo' }).click();
    await expect(celdas(page).first().locator('input.celda')).toHaveValue('9');
    await expect(
      page.locator('app-indicador-sincronizacion').getByText('Guardado', { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(celdas(page).first().locator('input.celda')).toHaveValue('9');
    await expect(
      celdas(page)
        .first()
        .getByText(/^Ajustado/),
    ).toHaveCount(0);
  });

  test('RN-130: con la unidad cerrada se consulta sin poder cambiar nada', async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    await docenteVerificado(page, request);
    const grupo = await grupoCalificado(page);
    await cerrarYGenerar(page);
    await aprobarTodas(page);
    await page
      .getByRole('link', { name: `Ir a boletas (${NOMBRES_CIERRE.length} aprobadas)` })
      .locator('visible=true')
      .click();
    await page
      .getByRole('button', { name: `Generar boletas (${NOMBRES_CIERRE.length})` })
      .locator('visible=true')
      .click();
    await expect(page.locator('.fila[data-estado="lista"]')).toHaveCount(NOMBRES_CIERRE.length, {
      timeout: 60_000,
    });
    await page
      .getByRole('button', { name: 'Dar por cerrada la unidad' })
      .locator('visible=true')
      .click();
    await page
      .getByRole('dialog', { name: '¿Dar por cerrada la unidad?' })
      .getByRole('button', { name: 'Cerrar la unidad' })
      .click();
    await expect(page.getByText(/Esta unidad está cerrada/)).toBeVisible();

    await page.goto(grupo);
    await abrirPorAlumno(page, 'Actividades');
    await expect(page.getByText(/Esta unidad está cerrada: puedes consultar/)).toBeVisible();
    const celda = celdas(page).first().locator('input.celda');
    await expect(celda).toHaveValue('9');
    await expect(celda).toHaveAttribute('readonly', '');
    await expect(page.getByRole('group', { name: 'Teclado rápido' })).toHaveCount(0);
    await sinFallasDeAccesibilidad(page);
  });
});
