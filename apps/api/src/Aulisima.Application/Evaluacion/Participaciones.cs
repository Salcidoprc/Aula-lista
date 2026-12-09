using Aulisima.Application.Comun;
using Aulisima.Application.Grupos;
using Aulisima.Domain.Comun;
using Aulisima.Domain.Evaluacion;
using Aulisima.Domain.Grupos;
using FluentValidation;

namespace Aulisima.Application.Evaluacion;

/// <summary>Una participación; las negativas traen su <see cref="Observacion"/> (RN-131).</summary>
public sealed record ParticipacionDto(Guid Id, Guid AlumnoId, DateOnly Fecha, bool Negativa = false, string? Observacion = null)
{
    public static ParticipacionDto De(Participacion p, Nota? observacion = null) =>
        new(p.Id, p.AlumnoId, p.Fecha, p.Negativa, observacion?.Texto);
}

/// <summary>
/// Una participación nueva (RN-122). <see cref="Id"/> lo genera el cliente, también sin conexión: si ya llegó, se
/// responde la guardada y no se duplica. Sin fecha, es la de hoy. Una <see cref="Negativa"/> exige
/// <see cref="Observacion"/> (RN-131).
/// </summary>
public sealed record DarParticipacion(Guid Id, Guid AlumnoId, DateOnly? Fecha, bool? Negativa = null, string? Observacion = null);

internal sealed class DarParticipacionValidador : AbstractValidator<DarParticipacion>
{
    public DarParticipacionValidador()
    {
        RuleFor(c => c.Id).NotEmpty();
        RuleFor(c => c.AlumnoId).NotEmpty();
        RuleFor(c => c.Observacion).MaximumLength(Nota.LongitudTexto * 2);
    }
}

/// <summary>RF-110: participaciones del grupo en un rango de fechas; sin rango, todas.</summary>
public sealed class ListarParticipacionesCasoUso(IRepositorioGrupos grupos, IRepositorioEvaluacion repositorio)
{
    public async Task<IReadOnlyList<ParticipacionDto>?> EjecutarAsync(Guid grupoId, DateOnly? desde, DateOnly? hasta, CancellationToken ct)
    {
        if (await grupos.GrupoAsync(grupoId, ct) is null)
        {
            return null;
        }

        var lista = await repositorio.ParticipacionesAsync(grupoId, desde ?? DateOnly.MinValue, hasta ?? DateOnly.MaxValue, ct);
        var notas = (await repositorio.NotasAsync(lista.Where(p => p.NotaId is not null).Select(p => p.NotaId!.Value).ToList(), ct))
            .ToDictionary(n => n.Id);
        return lista.Select(p => ParticipacionDto.De(p, p.NotaId is { } nota ? notas.GetValueOrDefault(nota) : null)).ToList();
    }
}

/// <summary>
/// RF-110, RN-122 a RN-125: da una participación a un alumno activo del grupo en la unidad que contiene la fecha, si
/// esa unidad admite captura. Cambia la calificación, así que en cierre marca la observación del alumno (RN-044).
/// RN-131: una negativa guarda su observación como nota de conducta del alumno, en la misma operación.
/// </summary>
public sealed class DarParticipacionCasoUso(
    IRepositorioGrupos grupos, IRepositorioEvaluacion repositorio, IUnidadDeTrabajo unidad, Cierre.AvisoDatosCambiaron aviso, TimeProvider reloj)
{
    public async Task<Resultado<ParticipacionDto>?> EjecutarAsync(Guid grupoId, DarParticipacion comando, CancellationToken ct)
    {
        if (await grupos.GrupoAsync(grupoId, ct) is not { } grupo)
        {
            return null;
        }

        if (await repositorio.ParticipacionAsync(comando.Id, ct) is { } repetida)
        {
            var suya = repetida.NotaId is { } notaId ? await repositorio.NotaAsync(notaId, ct) : null;
            return repetida.GrupoId == grupoId ? Resultado.Exito(ParticipacionDto.De(repetida, suya)) : null;
        }

        var negativa = comando.Negativa == true;
        if (negativa && (string.IsNullOrWhiteSpace(comando.Observacion) || comando.Observacion.Trim().Length > Nota.LongitudTexto))
        {
            return Resultado.Fallo<ParticipacionDto>(ErroresEvaluacion.ObservacionRequerida);
        }

        if (await grupos.AlumnoAsync(comando.AlumnoId, ct) is not { } alumno || alumno.GrupoId != grupoId)
        {
            return Resultado.Fallo<ParticipacionDto>(ErroresEvaluacion.ParticipacionInvalida);
        }

        var ahora = reloj.GetUtcNow();
        var fecha = comando.Fecha ?? DateOnly.FromDateTime(ahora.UtcDateTime);
        if (await ReglasAsistencia.PeriodoDeAsync(grupos, grupo, fecha, ct) is not { } periodo)
        {
            return Resultado.Fallo<ParticipacionDto>(ErroresEvaluacion.FechaFueraDeUnidad);
        }

        if (ReglasPeriodo.PuedeCapturar(periodo) is { } bloqueo)
        {
            return Resultado.Fallo<ParticipacionDto>(bloqueo); // RN-125
        }

        Nota? observacion = null;
        if (negativa)
        {
            var nota = Nota.Crear(Guid.CreateVersion7(), alumno, periodo.Periodo, comando.Observacion!, EtiquetaNota.Conducta, fecha, ahora);
            if (nota.EsFallo)
            {
                return Resultado.Fallo<ParticipacionDto>(nota.Error);
            }

            observacion = nota.Valor;
        }

        var creada = Participacion.Crear(comando.Id, alumno, periodo.Periodo, fecha, observacion, ahora);
        if (creada.EsFallo)
        {
            return Resultado.Fallo<ParticipacionDto>(creada.Error);
        }

        if (observacion is not null)
        {
            repositorio.Agregar(observacion);
        }

        repositorio.Agregar(creada.Valor);
        await aviso.AvisarAsync(periodo.Periodo.Id, [alumno.Id], ct); // RN-044
        await unidad.GuardarAsync(ct);
        return Resultado.Exito(ParticipacionDto.De(creada.Valor, observacion));
    }
}

/// <summary>RN-125: quita una participación mientras su unidad admita captura; la de una negativa se lleva su observación (RN-131).</summary>
public sealed class QuitarParticipacionCasoUso(
    IRepositorioGrupos grupos, IRepositorioEvaluacion repositorio, IUnidadDeTrabajo unidad, Cierre.AvisoDatosCambiaron aviso)
{
    public async Task<Resultado?> EjecutarAsync(Guid id, CancellationToken ct)
    {
        if (await repositorio.ParticipacionAsync(id, ct) is not { } participacion
            || await grupos.PeriodoAsync(participacion.PeriodoId, ct) is not { } periodo)
        {
            return null;
        }

        if (ReglasPeriodo.PuedeCapturar(periodo) is { } bloqueo)
        {
            return Resultado.Fallo(bloqueo);
        }

        if (participacion.NotaId is { } notaId && await repositorio.NotaAsync(notaId, ct) is { } nota)
        {
            repositorio.Borrar(nota);
        }

        repositorio.Borrar(participacion);
        await aviso.AvisarAsync(periodo.Periodo.Id, [participacion.AlumnoId], ct); // RN-044
        await unidad.GuardarAsync(ct);
        return Resultado.Exito();
    }
}
