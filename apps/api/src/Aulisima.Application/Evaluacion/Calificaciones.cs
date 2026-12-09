using System.Text.Json.Serialization;
using Aulisima.Application.Comun;
using Aulisima.Application.Grupos;
using Aulisima.Domain.Comun;
using Aulisima.Domain.Evaluacion;
using Aulisima.Domain.Grupos;
using FluentValidation;

namespace Aulisima.Application.Evaluacion;

public sealed record CriterioCeldaDto(Guid CriterioId, decimal? Valor, string Marca);

/// <summary>Una celda guardada. <see cref="Version"/> es la vigente en el servidor.</summary>
public sealed record CeldaDto(Guid ActividadId, Guid AlumnoId, decimal? Valor, string Marca, string Origen, int Version, IReadOnlyList<CriterioCeldaDto> Criterios)
{
    public static CeldaDto De(Calificacion c) => new(
        c.ActividadId, c.AlumnoId, c.Valor, c.Marca, c.Origen, c.Version,
        c.Criterios.Select(d => new CriterioCeldaDto(d.CriterioId, d.Valor, d.Marca)).ToList());
}

public sealed record AlumnoMatrizDto(Guid Id, int NumeroLista, string Nombres, string Apellidos, bool DadoDeBaja);

public sealed record PromedioRubroDto(Guid RubroId, decimal? Promedio);

/// <summary>
/// RN-033 a RN-035: promedios con 2 decimales, el del periodo y el final con la configuración del grupo, ya con los
/// <see cref="PuntosExtra"/> de las participaciones (RN-123, RN-124).
/// </summary>
public sealed record ResultadoAlumnoDto(
    Guid AlumnoId, IReadOnlyList<PromedioRubroDto> Rubros, decimal? Periodo, decimal? Final, IReadOnlyList<Guid> RubrosSinDatos,
    decimal PuntosExtra = 0m);

public sealed record RubroMatrizDto(RubroDto Rubro, IReadOnlyList<ActividadDto> Actividades);

public sealed record ConfiguracionMatrizDto(
    decimal CalifMinima, decimal CalifAprobatoria, int DecimalesFinal, string Redondeo, decimal ValorRetardo,
    decimal ValorParticipacion = Domain.Grupos.ValorParticipacion.PorDefecto);

/// <summary>
/// Cuántas participaciones extra tiene el alumno en la unidad (RN-122) y cuántas de ellas son negativas (RN-131);
/// <see cref="Cantidad"/> cuenta solo las que suman.
/// </summary>
public sealed record ParticipacionesAlumnoDto(Guid AlumnoId, int Cantidad, int Negativas = 0);

/// <summary>El estado del alumno en cada toma de la unidad, en orden de fecha (RN-103).</summary>
public sealed record AsistenciaAlumnoDto(Guid AlumnoId, IReadOnlyList<string> Estados);

/// <summary>
/// Todo lo que la captura y la tabla necesitan del periodo, también para guardarlo sin conexión. <see cref="Equipos"/>
/// son los de hoy; <see cref="Composiciones"/>, los guardados de cada actividad ya calificada por equipo (RN-116).
/// <see cref="Asistencia"/> trae las tomas de la unidad para el rubro de asistencia (RN-104) y <see cref="Tomas"/>
/// cuántas hay.
/// </summary>
public sealed record MatrizCalificacionesDto(
    Guid PeriodoId,
    Guid GrupoId,
    string Estado,
    bool SoloLectura,
    ConfiguracionMatrizDto Configuracion,
    decimal SumaPesos,
    IReadOnlyList<RubroMatrizDto> Rubros,
    IReadOnlyList<AlumnoMatrizDto> Alumnos,
    IReadOnlyList<CeldaDto> Celdas,
    IReadOnlyList<ResultadoAlumnoDto> Resultados,
    IReadOnlyList<EquipoDto> Equipos,
    IReadOnlyList<ComposicionDto> Composiciones,
    int Tomas,
    IReadOnlyList<AsistenciaAlumnoDto> Asistencia,
    bool ConPromedios = true)
{
    /// <summary>Participaciones extra de cada alumno en la unidad; solo los que tienen alguna (RN-122).</summary>
    public IReadOnlyList<ParticipacionesAlumnoDto> Participaciones { get; init; } = [];
}

/// <summary>RF-033, RF-034: matriz del periodo. Alumnos activos y, de solo lectura, las bajas con calificaciones.</summary>
public sealed class MatrizCalificacionesCasoUso(IRepositorioGrupos grupos, IRepositorioEvaluacion repositorio, ConsultaRubros consulta)
{
    public async Task<MatrizCalificacionesDto?> EjecutarAsync(Guid periodoId, CancellationToken ct)
    {
        if (await grupos.PeriodoAsync(periodoId, ct) is not { } periodo)
        {
            return null;
        }

        var rubros = await consulta.LeerAsync(periodo, ct);
        var actividades = await repositorio.ActividadesAsync(rubros.Rubros.Select(r => r.Id).ToList(), ct);
        var celdas = (await repositorio.CalificacionesAsync(actividades.Select(a => a.Id).ToList(), ct)).Where(c => !c.EstaVacia).ToList();
        var conCeldas = celdas.Select(c => c.AlumnoId).ToHashSet();
        var alumnos = (await grupos.AlumnosAsync(periodo.Grupo.Id, ct))
            .Where(a => a.EstaActivo || conCeldas.Contains(a.Id))
            .OrderBy(a => a.NumeroLista).ThenBy(a => a.Apellidos)
            .ToList();
        celdas = celdas.Where(c => alumnos.Any(a => a.Id == c.AlumnoId)).ToList();

        var capturadas = celdas.CountBy(c => c.ActividadId).ToDictionary();
        var porRubro = actividades.ToLookup(a => a.RubroId);
        var grupo = periodo.Grupo;
        var equipos = await repositorio.EquiposAsync(grupo.Id, ct);
        var composiciones = await repositorio.ComposicionesAsync(
            actividades.Where(a => a.Modo == ModoActividad.PorEquipo).Select(a => a.Id).ToList(), ct);
        var tomas = await repositorio.TomasAsync(grupo.Id, periodo.Unidad.Inicio, periodo.Unidad.Fin, ct);
        var asistencia = ReglasAsistencia.PorAlumno(tomas);
        var participaciones = await repositorio.ParticipacionesDelPeriodoAsync(periodo.Periodo.Id, ct);
        return new MatrizCalificacionesDto(
            periodo.Periodo.Id,
            grupo.Id,
            periodo.Periodo.Estado,
            ReglasPeriodo.PuedeCapturar(periodo) is not null,
            new ConfiguracionMatrizDto(
                grupo.CalifMinima, grupo.CalifAprobatoria, grupo.DecimalesFinal, grupo.Redondeo, grupo.ValorRetardo, grupo.ValorParticipacion),
            rubros.SumaPesos,
            rubros.Rubros.Select(r => new RubroMatrizDto(
                r, porRubro[r.Id].OrderBy(a => a.Orden).Select(a => ActividadDto.De(a, capturadas.GetValueOrDefault(a.Id))).ToList())).ToList(),
            alumnos.Select(a => new AlumnoMatrizDto(a.Id, a.NumeroLista, a.Nombres, a.Apellidos, !a.EstaActivo)).ToList(),
            celdas.Select(CeldaDto.De).ToList(),
            Calcular(rubros.Rubros, porRubro, celdas, asistencia, participaciones, alumnos, ReglasPeriodo.Configuracion(grupo)),
            equipos.Select(EquipoDto.De).ToList(),
            composiciones
                .GroupBy(c => (c.ActividadId, c.EquipoId))
                .Select(g => new ComposicionDto(g.Key.ActividadId, g.Key.EquipoId, g.First().NombreEquipo, g.Select(c => c.AlumnoId).ToList()))
                .ToList(),
            tomas.Count,
            alumnos.Where(a => asistencia.ContainsKey(a.Id)).Select(a => new AsistenciaAlumnoDto(a.Id, asistencia[a.Id])).ToList())
        {
            Participaciones = alumnos.Where(a => participaciones.ContainsKey(a.Id))
                .Select(a => new ParticipacionesAlumnoDto(a.Id, participaciones[a.Id].Positivas, participaciones[a.Id].Negativas)).ToList(),
        };
    }

    private static List<ResultadoAlumnoDto> Calcular(
        IReadOnlyList<RubroDto> rubros, ILookup<Guid, Actividad> porRubro, IReadOnlyList<Calificacion> celdas,
        IReadOnlyDictionary<Guid, IReadOnlyList<string>> asistencia, IReadOnlyDictionary<Guid, ConteoParticipaciones> participaciones,
        IReadOnlyList<Alumno> alumnos, ConfiguracionCalculo configuracion)
    {
        var porCelda = celdas.ToDictionary(c => (c.ActividadId, c.AlumnoId));
        return alumnos.Select(alumno =>
        {
            var entrada = rubros.Select(r => new RubroCalculo(
                r.Id, r.Peso, r.Comportamiento, r.Forma, r.CalifMinima,
                r.Criterios.Select(c => new CriterioCalculo(c.Id, c.Peso, c.Forma, c.CalifMinima)).ToList(),
                porRubro[r.Id].Select(a => porCelda.TryGetValue((a.Id, alumno.Id), out var c) ? c.ACalculo() : CeldaCalculo.Vacia).ToList(),
                asistencia.GetValueOrDefault(alumno.Id)))
                .ToList();
            var conteo = participaciones.GetValueOrDefault(alumno.Id);
            var resultado = Calculo.Periodo(entrada, configuracion, conteo.Positivas, conteo.Negativas);
            return new ResultadoAlumnoDto(
                alumno.Id,
                resultado.Rubros.Select(r => new PromedioRubroDto(r.RubroId, r.Promedio is { } p ? Calculo.Redondear(p, 2, Redondeo.Cercano) : null)).ToList(),
                resultado.Periodo,
                resultado.Final,
                resultado.RubrosSinDatos,
                resultado.PuntosExtra);
        }).ToList();
    }
}

/// <summary>
/// RN-097: la matriz que ve el docente. Sin la función de promedios (grupo Gratis) llega sin <c>Resultados</c> y con
/// <c>ConPromedios</c> en falso; la captura sigue completa. Cierre, boletas y Excel calculan con la matriz completa.
/// </summary>
public sealed class VerMatrizCalificacionesCasoUso(MatrizCalificacionesCasoUso matriz, IRepositorioGrupos grupos, Planes.AccesoPro acceso)
{
    public async Task<MatrizCalificacionesDto?> EjecutarAsync(Guid periodoId, CancellationToken ct)
    {
        if (await matriz.EjecutarAsync(periodoId, ct) is not { } completa || await grupos.GrupoAsync(completa.GrupoId, ct) is not { } grupo)
        {
            return null;
        }

        return await acceso.TieneFuncionAsync(grupo, Domain.Planes.FuncionCatalogo.Promedios, ct)
            ? completa
            : completa with { Resultados = [], ConPromedios = false };
    }
}

public sealed record CriterioCambio(Guid CriterioId, decimal? Valor, string Marca);

/// <summary>
/// Lo capturado en una celda. <see cref="Id"/> es el UUID de la cola sin conexión (RF-037). Con
/// <see cref="EquipoId"/> (y <see cref="AlumnoId"/> vacío) se califica a un equipo de una actividad por equipo
/// (RN-115). <see cref="Vista"/> y <see cref="SinConexion"/> solo alimentan la métrica de captura (SPEC-09).
/// </summary>
public sealed record CambioCelda(
    Guid? Id, Guid ActividadId, Guid AlumnoId, decimal? Valor, string Marca, IReadOnlyList<CriterioCambio>? Criterios, int? Version,
    Guid? EquipoId = null, string? Vista = null, bool SinConexion = false)
{
    public static readonly string[] Vistas = ["actividad", "tabla", "alumno"];

    [JsonIgnore]
    public bool EsDeEquipo => EquipoId is { } e && e != Guid.Empty;
}

public sealed record GuardarCalificaciones(IReadOnlyList<CambioCelda> Celdas);

/// <summary>RF-037: la cola sin conexión, en lotes de hasta 100 cambios con su UUID.</summary>
public sealed record SincronizarCambios(IReadOnlyList<CambioCelda> Cambios);

/// <summary>Una celda que no se guardó, con su motivo y la versión vigente para que el cliente la reponga.</summary>
public sealed record CeldaRechazada(
    Guid? Id, Guid ActividadId, Guid AlumnoId, string Codigo, string Mensaje, CeldaDto? Vigente, Guid? EquipoId = null);

/// <summary>Aplicadas y rechazadas por celda: una celda mala no detiene la cola.</summary>
public sealed record ResultadoCalificaciones(IReadOnlyList<CeldaDto> Aplicadas, IReadOnlyList<CeldaRechazada> Rechazadas);

internal static class ReglasLote
{
    public const int Maximo = 100;

    public static void Validar(AbstractValidator<CambioCelda> v)
    {
        v.RuleFor(c => c.ActividadId).NotEmpty();
        v.RuleFor(c => c.AlumnoId).Must((c, alumno) => c.EsDeEquipo ? alumno == Guid.Empty : alumno != Guid.Empty)
            .WithMessage("Cada cambio es de un alumno o de un equipo.");
        v.RuleFor(c => c.Marca).NotNull().MaximumLength(20);
        v.RuleFor(c => c.Criterios).Must(c => c is null || c.Count <= Rubro.MaximoCriterios);
        v.RuleForEach(c => c.Criterios).ChildRules(c => c.RuleFor(x => x.Marca).NotNull().MaximumLength(20));
        v.RuleFor(c => c.Vista).Must(vista => vista is null || CambioCelda.Vistas.Contains(vista));
    }
}

internal sealed class CambioCeldaValidador : AbstractValidator<CambioCelda>
{
    public CambioCeldaValidador() => ReglasLote.Validar(this);
}

internal sealed class GuardarCalificacionesValidador : AbstractValidator<GuardarCalificaciones>
{
    public GuardarCalificacionesValidador()
    {
        RuleFor(c => c.Celdas).NotEmpty().Must(c => c.Count <= ReglasLote.Maximo);
        RuleForEach(c => c.Celdas).SetValidator(new CambioCeldaValidador());
    }
}

internal sealed class SincronizarCambiosValidador : AbstractValidator<SincronizarCambios>
{
    public SincronizarCambiosValidador()
    {
        RuleFor(c => c.Cambios).NotEmpty().Must(c => c.Count <= ReglasLote.Maximo);
        RuleForEach(c => c.Cambios).SetValidator(new CambioCeldaValidador());
        RuleForEach(c => c.Cambios).Must(c => c.Id is { } id && id != Guid.Empty).WithMessage("Cada cambio lleva su UUID.");
        RuleFor(c => c.Cambios).Must(c => c.Select(x => x.Id).Distinct().Count() == c.Count).WithMessage("Los UUID no se repiten.");
    }
}

/// <summary>
/// RF-033, RF-037: guarda celdas en lote. La última escritura gana (02-arquitectura) y cada celda se valida sola
/// (RN-030, RN-118, RN-119). Un cambio cuyo UUID ya se aplicó no se aplica otra vez: responde la celda vigente.
/// </summary>
public sealed class GuardarCalificacionesCasoUso(
    IRepositorioGrupos grupos,
    IRepositorioEvaluacion repositorio,
    IContextoUsuario usuario,
    IUnidadDeTrabajo unidad,
    Cierre.AvisoDatosCambiaron aviso,
    Operacion.IEventosProducto eventos,
    TimeProvider reloj)
{
    /// <summary>PUT /calificaciones: el lote entero usa la <c>Idempotency-Key</c> como su UUID.</summary>
    public async Task<ResultadoCalificaciones> EjecutarAsync(GuardarCalificaciones comando, Guid? claveIdempotencia, CancellationToken ct)
    {
        if (claveIdempotencia is { } clave && (await repositorio.CambiosAplicadosAsync([clave], ct)).Count > 0)
        {
            return await VigentesAsync(comando.Celdas, ct);
        }

        var resultado = await AplicarAsync(comando.Celdas, ct);
        if (claveIdempotencia is { } nueva)
        {
            repositorio.Agregar(CambioSincronizado.Registrar(nueva, Docente, reloj.GetUtcNow()));
        }

        await unidad.GuardarAsync(ct);
        await RegistrarCapturaAsync(comando.Celdas, resultado, ct);
        return resultado;
    }

    /// <summary>POST /sincronizacion: cada cambio trae su UUID y se descarta si ya llegó.</summary>
    public async Task<ResultadoCalificaciones> EjecutarAsync(SincronizarCambios comando, CancellationToken ct)
    {
        var aplicados = await repositorio.CambiosAplicadosAsync(comando.Cambios.Select(c => c.Id!.Value).ToList(), ct);
        var repetidos = comando.Cambios.Where(c => aplicados.Contains(c.Id!.Value)).ToList();
        var nuevos = comando.Cambios.Where(c => !aplicados.Contains(c.Id!.Value)).ToList();

        var resultado = await AplicarAsync(nuevos, ct);
        var ahora = reloj.GetUtcNow();
        foreach (var cambio in nuevos.Where(c => resultado.Rechazadas.All(r => r.Id != c.Id)))
        {
            repositorio.Agregar(CambioSincronizado.Registrar(cambio.Id!.Value, Docente, ahora));
        }

        await unidad.GuardarAsync(ct);
        await RegistrarCapturaAsync(nuevos, resultado, ct);
        if (repetidos.Count == 0)
        {
            return resultado;
        }

        var vigentes = await VigentesAsync(repetidos, ct);
        return new ResultadoCalificaciones([.. vigentes.Aplicadas, .. resultado.Aplicadas], [.. vigentes.Rechazadas, .. resultado.Rechazadas]);
    }

    /// <summary>
    /// SPEC-09: un evento por docente, día, vista y modo; la clave descarta el resto del día, así la tabla no crece por
    /// cada celda.
    /// </summary>
    private async Task RegistrarCapturaAsync(IReadOnlyList<CambioCelda> cambios, ResultadoCalificaciones resultado, CancellationToken ct)
    {
        if (resultado.Aplicadas.Count == 0)
        {
            return;
        }

        var dia = Operacion.Calendario.Hoy(reloj.GetUtcNow()).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        var rechazadas = resultado.Rechazadas.Select(r => r.Id).ToHashSet();
        foreach (var (vista, sinConexion) in cambios.Where(c => c.Id is null || !rechazadas.Contains(c.Id))
                     .Select(c => (c.Vista ?? "actividad", c.SinConexion)).Distinct())
        {
            await eventos.RegistrarAsync(
                Domain.Operacion.EventoProducto.CalificacionCapturada,
                Docente,
                new Dictionary<string, object?> { ["vista"] = vista, ["sin_conexion"] = sinConexion },
                $"{dia}:{vista}:{(sinConexion ? 1 : 0)}",
                ct);
        }
    }

    private readonly Dictionary<Guid, (Rubro Rubro, PeriodoCompleto Periodo, IReadOnlyList<Alumno> Alumnos)?> _rubros = [];
    private readonly Dictionary<Guid, Actividad?> _actividades = [];
    private readonly Dictionary<(Guid, Guid), Calificacion> _celdas = [];
    private readonly Dictionary<Guid, List<ActividadEquipo>> _composiciones = [];
    private readonly Dictionary<Guid, IReadOnlyList<Equipo>> _equipos = [];

    private async Task<ResultadoCalificaciones> AplicarAsync(IReadOnlyList<CambioCelda> cambios, CancellationToken ct)
    {
        await CargarAsync(cambios, ct);
        var ahora = reloj.GetUtcNow();
        var aplicadas = new Dictionary<(Guid, Guid), Calificacion>();
        var rechazadas = new List<CeldaRechazada>();
        foreach (var cambio in cambios)
        {
            if (Revisar(cambio) is { } error)
            {
                rechazadas.Add(Rechazo(cambio, error));
                continue;
            }

            var actividad = _actividades[cambio.ActividadId]!;
            var rubro = _rubros[actividad.RubroId]!.Value.Rubro;
            var reglas = new ReglasCelda(rubro.Forma, rubro.CalifMinima,
                rubro.Criterios.Select(c => new CriterioCalculo(c.Id, c.Peso, c.Forma, c.CalifMinima)).ToList());
            var criterios = (cambio.Criterios ?? []).Select(c => new CeldaCriterio(c.CriterioId, c.Valor, c.Marca)).ToList();
            if (Calificacion.Validar(reglas, cambio.Valor, cambio.Marca, criterios) is { } invalida)
            {
                rechazadas.Add(Rechazo(cambio, invalida));
                continue;
            }

            if (cambio.EsDeEquipo)
            {
                // RN-115: se copia a cada integrante salvo a los ajustados, que conservan lo suyo.
                foreach (var alumnoId in Integrantes(actividad, cambio.EquipoId!.Value, ahora))
                {
                    var celda = Celda(actividad, alumnoId, ahora);
                    if (celda.Origen != OrigenCalificacion.Ajustada)
                    {
                        celda.Aplicar(reglas, cambio.Valor, cambio.Marca, criterios, ahora, OrigenCalificacion.Equipo);
                        Guardar(celda);
                    }

                    aplicadas[(actividad.Id, alumnoId)] = celda;
                }

                continue;
            }

            // En una actividad por equipo, calificar a un integrante por separado es un ajuste (RN-115).
            var origen = actividad.Modo == ModoActividad.PorEquipo && Composicion(actividad).Any(c => c.AlumnoId == cambio.AlumnoId)
                ? OrigenCalificacion.Ajustada
                : OrigenCalificacion.Individual;
            var individual = Celda(actividad, cambio.AlumnoId, ahora);
            individual.Aplicar(reglas, cambio.Valor, cambio.Marca, criterios, ahora, origen);
            Guardar(individual);
            aplicadas[(actividad.Id, cambio.AlumnoId)] = individual;
        }

        // RN-044: la observación aprobada de quien cambió vuelve a borrador.
        foreach (var periodo in aplicadas.Keys.GroupBy(k => _rubros[_actividades[k.Item1]!.RubroId]!.Value.Periodo.Periodo.Id))
        {
            await aviso.AvisarAsync(periodo.Key, periodo.Select(k => k.Item2).Distinct().ToList(), ct);
        }

        return new ResultadoCalificaciones(aplicadas.Values.Select(CeldaDto.De).ToList(), rechazadas);
    }

    private ErrorNegocio? Revisar(CambioCelda cambio)
    {
        if (_actividades.GetValueOrDefault(cambio.ActividadId) is not { } actividad
            || _rubros.GetValueOrDefault(actividad.RubroId) is not { } contexto)
        {
            return ErroresEvaluacion.CeldaInexistente;
        }

        if (cambio.EsDeEquipo)
        {
            if (actividad.Modo != ModoActividad.PorEquipo || !Composicion(actividad).Any(c => c.EquipoId == cambio.EquipoId))
            {
                return ErroresEvaluacion.CeldaInexistente;
            }
        }
        else if (contexto.Alumnos.FirstOrDefault(a => a.Id == cambio.AlumnoId) is not { } alumno)
        {
            return ErroresEvaluacion.CeldaInexistente;
        }
        else if (!alumno.EstaActivo)
        {
            return ReglasPeriodo.PuedeCapturar(contexto.Periodo) ?? ErroresGrupos.AlumnoDadoDeBaja;
        }

        return ReglasPeriodo.PuedeCapturar(contexto.Periodo);
    }

    private Calificacion Celda(Actividad actividad, Guid alumnoId, DateTimeOffset ahora) =>
        _celdas.GetValueOrDefault((actividad.Id, alumnoId)) ?? Calificacion.Nueva(actividad, alumnoId, ahora);

    /// <summary>Una celda nueva se agrega solo cuando ya pasó sus reglas.</summary>
    private void Guardar(Calificacion celda)
    {
        if (_celdas.TryAdd((celda.ActividadId, celda.AlumnoId), celda))
        {
            repositorio.Agregar(celda);
        }
    }

    /// <summary>
    /// RN-116: la composición guardada de la actividad o, si todavía no se califica por equipo, la de hoy (sin
    /// guardar). Solo integrantes activos.
    /// </summary>
    private List<(Guid EquipoId, Guid AlumnoId)> Composicion(Actividad actividad)
    {
        if (_composiciones.TryGetValue(actividad.Id, out var guardada) && guardada.Count > 0)
        {
            return guardada.Select(c => (c.EquipoId, c.AlumnoId)).ToList();
        }

        var contexto = _rubros[actividad.RubroId]!.Value;
        var activos = contexto.Alumnos.Where(a => a.EstaActivo).Select(a => a.Id).ToHashSet();
        return (_equipos.GetValueOrDefault(contexto.Periodo.Grupo.Id) ?? [])
            .SelectMany(e => e.Integrantes.Where(i => activos.Contains(i.AlumnoId)).Select(i => (e.Id, i.AlumnoId)))
            .ToList();
    }

    /// <summary>Los integrantes del equipo en esta actividad; la primera calificación por equipo guarda la composición.</summary>
    private List<Guid> Integrantes(Actividad actividad, Guid equipoId, DateTimeOffset ahora)
    {
        if (!_composiciones.TryGetValue(actividad.Id, out var guardada) || guardada.Count == 0)
        {
            var contexto = _rubros[actividad.RubroId]!.Value;
            var activos = contexto.Alumnos.Where(a => a.EstaActivo).Select(a => a.Id).ToHashSet();
            guardada = [.. ActividadEquipo.Tomar(actividad, _equipos.GetValueOrDefault(contexto.Periodo.Grupo.Id) ?? [], activos, ahora)];
            foreach (var integrante in guardada)
            {
                repositorio.Agregar(integrante);
            }

            _composiciones[actividad.Id] = guardada;
        }

        var bajas = _rubros[actividad.RubroId]!.Value.Alumnos.Where(a => !a.EstaActivo).Select(a => a.Id).ToHashSet();
        return guardada.Where(c => c.EquipoId == equipoId && !bajas.Contains(c.AlumnoId)).Select(c => c.AlumnoId).ToList();
    }

    private CeldaRechazada Rechazo(CambioCelda cambio, ErrorNegocio error) => new(
        cambio.Id, cambio.ActividadId, cambio.AlumnoId, error.Codigo, error.Mensaje,
        _celdas.TryGetValue((cambio.ActividadId, cambio.AlumnoId), out var vigente) ? CeldaDto.De(vigente) : null,
        cambio.EsDeEquipo ? cambio.EquipoId : null);

    private async Task CargarAsync(IReadOnlyList<CambioCelda> cambios, CancellationToken ct)
    {
        var ids = cambios.Select(c => c.ActividadId).Distinct().Where(id => !_actividades.ContainsKey(id)).ToList();
        if (ids.Count == 0)
        {
            return;
        }

        var actividades = await repositorio.ActividadesPorIdAsync(ids, ct);
        foreach (var id in ids)
        {
            _actividades[id] = actividades.FirstOrDefault(a => a.Id == id);
        }

        var rubroIds = actividades.Select(a => a.RubroId).Distinct().Where(id => !_rubros.ContainsKey(id)).ToList();
        var alumnosPorGrupo = new Dictionary<Guid, IReadOnlyList<Alumno>>();
        foreach (var rubro in await repositorio.RubrosPorIdAsync(rubroIds, ct))
        {
            if (await grupos.PeriodoAsync(rubro.PeriodoId, ct) is not { } periodo)
            {
                continue;
            }

            if (!alumnosPorGrupo.TryGetValue(periodo.Grupo.Id, out var alumnos))
            {
                alumnos = await grupos.AlumnosAsync(periodo.Grupo.Id, ct);
                alumnosPorGrupo[periodo.Grupo.Id] = alumnos;
            }

            _rubros[rubro.Id] = (rubro, periodo, alumnos);
        }

        foreach (var celda in await repositorio.CalificacionesAsync(actividades.Select(a => a.Id).ToList(), ct))
        {
            _celdas.TryAdd((celda.ActividadId, celda.AlumnoId), celda);
        }

        var porEquipo = actividades.Where(a => a.Modo == ModoActividad.PorEquipo).ToList();
        foreach (var grupo in porEquipo.Select(a => _rubros.GetValueOrDefault(a.RubroId)?.Periodo.Grupo.Id).OfType<Guid>().Distinct())
        {
            if (!_equipos.ContainsKey(grupo))
            {
                _equipos[grupo] = await repositorio.EquiposAsync(grupo, ct);
            }
        }

        foreach (var composicion in (await repositorio.ComposicionesAsync(porEquipo.Select(a => a.Id).ToList(), ct)).GroupBy(c => c.ActividadId))
        {
            _composiciones[composicion.Key] = [.. composicion];
        }
    }

    private async Task<ResultadoCalificaciones> VigentesAsync(IReadOnlyList<CambioCelda> cambios, CancellationToken ct)
    {
        await CargarAsync(cambios, ct);
        var aplicadas = cambios
            .SelectMany(c => c.EsDeEquipo
                ? (_composiciones.GetValueOrDefault(c.ActividadId) ?? []).Where(x => x.EquipoId == c.EquipoId)
                    .Select(x => _celdas.GetValueOrDefault((c.ActividadId, x.AlumnoId)))
                : [_celdas.GetValueOrDefault((c.ActividadId, c.AlumnoId))])
            .OfType<Calificacion>()
            .DistinctBy(c => (c.ActividadId, c.AlumnoId))
            .Select(CeldaDto.De)
            .ToList();
        return new ResultadoCalificaciones(aplicadas, []);
    }

    private Guid Docente => usuario.DocenteId ?? throw new InvalidOperationException("La captura requiere un docente autenticado.");
}
