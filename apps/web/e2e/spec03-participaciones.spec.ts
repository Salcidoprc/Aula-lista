import { Page, expect, test } from '@playwright/test';
import { sinFallasDeAccesibilidad } from './cuenta';
import { crearCicloYGrupo, docenteVerificado } from './grupos';

const ALUMNOS = ['López Ruiz Ana', 'Muñoz Pérez Bruno', 'Ortega Díaz Carla', 'Vega Cruz Diego'];

async function grupoConAlumnos(page: Page): Promise<string> {
  await crearCicloYGrupo(page);
  const grupo = new URL(page.url()).pathname.replace(/\/alumnos$/, '');
  await page.goto(grupo + '/importar?origen=texto');
  await page.getByLabel('Lista de alumnos').fill(ALUMNOS.join('\n'));
  await page.getByRole('button', { name: 'Ver cómo queda' }).click();
  await page.getByRole('button', { name: `Importar ${ALUMNOS.length} alumnos` }).click();
  await expect(page.getByText(`Se importaron ${ALUMNOS.length} alumnos.`)).toBeVisible();
  return grupo;
}

const filas = (page: Page) => page.locator('button.fila');
const sincronizacion = (page: Page) => page.locator('app-indicador-sincronizacion .texto');

const hoja = (page: Page) => page.getByRole('dialog');
/** La fila del alumno en la lista; los avisos también son elementos de lista. */
const alumno = (page: Page, nombre: string) => page.locator('ol.lista > li', { hasText: nombre });

test.describe('SPEC-03: participaciones extra', () => {
  test('RF-110 y RF-113: un toque suma como el pase de lista; el valor solo se cambia en la configuración', async ({
    page,
    request,
  }) => {
    await docenteVerificado(page, request);
    const grupo = await grupoConAlumnos(page);

    await page.goto(grupo);
    await page.getByRole('link', { name: 'Participaciones' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Participaciones' })).toBeVisible();
    await expect(filas(page)).toHaveCount(4);
    await expect(
      page.getByText('Cada participación vale 0.10.').locator('visible=true'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cambiar' })).toHaveCount(0);
    await sinFallasDeAccesibilidad(page);

    // Buscar sin acentos y con Enter suma al único que coincide.
    await page.getByLabel('Buscar alumno').fill('munoz');
    await expect(filas(page)).toHaveCount(1);
    await page.getByLabel('Buscar alumno').press('Enter');
    await expect(page.getByLabel('Buscar alumno')).toHaveValue('');
    await expect(filas(page)).toHaveCount(4);

    // Un toque por participación.
    await page.getByRole('button', { name: /^Sumar una participación a .*Carla$/ }).click();
    await page.getByRole('button', { name: /^Sumar una participación a .*Carla$/ }).click();
    await expect(alumno(page, 'Carla')).toContainText('2 hoy');
    await expect(alumno(page, 'Carla')).toContainText('2 en la unidad · +0.20');
    await expect(sincronizacion(page)).toHaveText('Guardado');

    // RN-131: la llamada de atención pide la observación y resta del extra.
    await page.getByRole('button', { name: /^Llamada de atención a .*Carla$/ }).click();
    await expect(hoja(page)).toBeVisible();
    await expect(hoja(page)).toHaveCSS('opacity', '1');
    await sinFallasDeAccesibilidad(page);
    await page.getByRole('button', { name: 'Guardar llamada de atención' }).click();
    await expect(page.getByText('Escribe qué pasó')).toBeVisible();
    await page.getByLabel('¿Qué pasó?').fill('Interrumpió la exposición de su equipo');
    await page.getByRole('button', { name: 'Guardar llamada de atención' }).click();
    await expect(hoja(page)).toBeHidden();
    await expect(alumno(page, 'Carla')).toContainText('1 llamada');
    await expect(alumno(page, 'Carla')).toContainText('2 en la unidad · +0.10');

    // RN-132: una observación suelta no cambia los puntos.
    await page.getByRole('button', { name: /^Observación de .*Ana$/ }).click();
    await page.getByLabel('¿Qué observaste?').fill('Ayudó a un compañero con fracciones');
    await page.getByRole('button', { name: 'Guardar observación' }).click();
    await expect(page.getByText('Observación guardada en la ficha')).toBeVisible();
    await expect(sincronizacion(page)).toHaveText('Guardado');

    // La hoja enseña lo de hoy y deja quitar una participación dada por error (RF-111).
    await page.getByRole('button', { name: /^Observación de .*Carla$/ }).click();
    const hoy = hoja(page).getByRole('listitem');
    await expect(hoy).toHaveCount(3);
    await expect(hoja(page)).toContainText('Interrumpió la exposición de su equipo');
    await hoja(page).getByRole('button', { name: 'Quitar esta participación' }).first().click();
    await expect(hoy).toHaveCount(2);
    await hoja(page).getByRole('button', { name: 'Cerrar' }).click();
    await expect(sincronizacion(page)).toHaveText('Guardado');
    await page.reload();
    await expect(alumno(page, 'Carla')).toContainText('1 hoy');
    await expect(alumno(page, 'Carla')).toContainText('1 llamada');
    await expect(alumno(page, 'Carla')).toContainText('1 en la unidad · +0.00');

    // Las observaciones se acumulan en la ficha del alumno.
    await page.getByRole('button', { name: /^Observación de .*Carla$/ }).click();
    await hoja(page).getByRole('link', { name: 'Ver su ficha completa' }).click();
    await expect(page.getByText('Interrumpió la exposición de su equipo')).toBeVisible();
    await expect(page.locator('.nota', { hasText: 'Interrumpió' })).toContainText('Conducta');

    // El valor se cambia en la configuración del grupo.
    await page.goto(grupo + '/participaciones');
    await page
      .getByRole('link', { name: 'Se cambia en Configuración' })
      .locator('visible=true')
      .click();
    await expect(page).toHaveURL(/\/ajustes$/);
  });

  test('RF-111: sin señal se suman, se dan llamadas y se quitan, y al volver la red llegan una sola vez', async ({
    page,
    context,
    request,
  }) => {
    await docenteVerificado(page, request);
    const grupo = await grupoConAlumnos(page);
    await page.goto(grupo + '/participaciones');
    await expect(filas(page)).toHaveCount(4);

    await context.setOffline(true);
    const ana = page.getByRole('button', { name: /^Sumar una participación a .*Ana$/ });
    for (let i = 0; i < 3; i++) {
      await ana.click();
    }
    await page.getByRole('button', { name: /^Llamada de atención a .*Ana$/ }).click();
    await page.getByLabel('¿Qué pasó?').fill('No trajo material');
    await page.getByRole('button', { name: 'Guardar llamada de atención' }).click();
    await page.getByRole('button', { name: /^Observación de .*Ana$/ }).click();
    await hoja(page).getByRole('button', { name: 'Quitar esta participación' }).first().click();
    await hoja(page).getByRole('button', { name: 'Cerrar' }).click();
    await expect(alumno(page, 'Ana')).toContainText('2 hoy');
    await expect(alumno(page, 'Ana')).toContainText('1 llamada');
    await expect(sincronizacion(page)).toHaveText('Sin conexión: guardado aquí');

    await context.setOffline(false);
    await expect(sincronizacion(page)).toHaveText('Guardado');
    await page.reload();
    await expect(alumno(page, 'Ana')).toContainText('2 hoy');
    await expect(alumno(page, 'Ana')).toContainText('1 llamada');
  });
});
