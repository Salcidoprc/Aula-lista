using Aulisima.Domain.Comun;
using Aulisima.Domain.Grupos;

namespace Aulisima.Domain.Evaluacion;

/// <summary>
/// Una participación extra que el docente dio a un alumno en clase (RN-122, ADR-0019). La fecha decide la unidad. Cada
/// una es un registro nuevo con el id que genera el cliente: dos dispositivos sin señal nunca chocan y reenviarla no la
/// duplica. Quitarla es borrar el registro. Lo que vale lo decide el grupo al calcular (RN-123). Una negativa
/// (RN-131) lleva siempre una observación, que se guarda como nota de conducta del alumno (<see cref="NotaId"/>).
/// </summary>
public sealed class Participacion : Entidad
{
    private Participacion(Guid id, Alumno alumno, Guid periodoId, DateOnly fecha, Nota? observacion, DateTimeOffset ahora)
        : base(id, ahora)
    {
        Negativa = observacion is not null;
        NotaId = observacion?.Id;
        GrupoId = alumno.GrupoId;
        AlumnoId = alumno.Id;
        DocenteId = alumno.DocenteId;
        PeriodoId = periodoId;
        Fecha = fecha;
    }

    private Participacion()
    {
    }

    public Guid GrupoId { get; private set; }

    public Guid AlumnoId { get; private set; }

    public Guid DocenteId { get; private set; }

    public Guid PeriodoId { get; private set; }

    public DateOnly Fecha { get; private set; }

    /// <summary>RN-131: resta en lugar de sumar y trae su observación.</summary>
    public bool Negativa { get; private set; }

    /// <summary>La nota de conducta con la observación de una negativa; se borra con ella.</summary>
    public Guid? NotaId { get; private set; }

    /// <summary>Solo a alumnos activos (RN-122); la unidad la valida quien la crea (RN-125).</summary>
    public static Resultado<Participacion> Crear(Guid id, Alumno alumno, Periodo periodo, DateOnly fecha, DateTimeOffset ahora) =>
        Crear(id, alumno, periodo, fecha, null, ahora);

    /// <summary>
    /// RN-131: una negativa es una participación con su <paramref name="observacion"/>, la nota de conducta que se
    /// acumula en la ficha del alumno. La nota debe ser del mismo alumno y de la misma unidad.
    /// </summary>
    public static Resultado<Participacion> Crear(Guid id, Alumno alumno, Periodo periodo, DateOnly fecha, Nota? observacion, DateTimeOffset ahora)
    {
        if (id == Guid.Empty || periodo.GrupoId != alumno.GrupoId
            || (observacion is not null && (observacion.AlumnoId != alumno.Id || observacion.PeriodoId != periodo.Id)))
        {
            return Resultado.Fallo<Participacion>(ErroresEvaluacion.ParticipacionInvalida);
        }

        return alumno.EstaActivo
            ? Resultado.Exito(new Participacion(id, alumno, periodo.Id, fecha, observacion, ahora))
            : Resultado.Fallo<Participacion>(ErroresGrupos.AlumnoDadoDeBaja);
    }
}

/// <summary>Participaciones de un alumno en la unidad: las que suman y las negativas (RN-123, RN-131).</summary>
public readonly record struct ConteoParticipaciones(int Positivas, int Negativas)
{
    public static readonly ConteoParticipaciones Ninguna = new(0, 0);

    public bool HayAlguna => Positivas > 0 || Negativas > 0;
}

/// <summary>
/// RN-123 y RN-131: puntos extra = (positivas − negativas) por el valor vigente del grupo. Pueden ser negativos: el
/// cálculo cuida que la calificación no baje de la mínima (RN-124).
/// </summary>
public static class ReglasParticipacion
{
    public static decimal Puntos(int cantidad, decimal valor) => cantidad * valor;

    public static decimal Puntos(ConteoParticipaciones conteo, decimal valor) =>
        (conteo.Positivas - conteo.Negativas) * valor;
}
