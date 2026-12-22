import { prepararDiagramaComparacion } from './diagrama-comparacion.adapter';
import { compararVersiones } from './comparar-versiones';
import type { ReglaNegocioActividad } from '../models/diagrama.model';

describe('prepararDiagramaComparacion', () => {
  function version(nodo: string, fin: string, transicion: string, actividadId: number, finId: number, docComun: number, reglasNegocio: ReglaNegocioActividad[] = []) {
    const xml = `<process-definition><task-node id="${nodo}" name="Revisar" x="99"><transition id="${transicion}" name="Continuar" to="${fin}"/></task-node><end-state id="${fin}" name="Fin"/></process-definition>`;
    const tareas = {
      activities: [
        { activity_id: actividadId, process_id: actividadId, id_elemento: nodo, activity_name: 'Revisar', activitytype_id: 'tarea', activity_time: 2, timeunit_id: 'dias', documentoComunActividad: [{ doc_comun_id: docComun }], usuariosPreAsignados: [], metadatosDisponibles: [], metadatosTransferidos: [], timers: [], mensajes: [] },
        { activity_id: finId, process_id: actividadId, id_elemento: fin, activity_name: 'Fin', activitytype_id: 'fin', activity_time: 0, timeunit_id: null, documentoComunActividad: [], usuariosPreAsignados: [], metadatosDisponibles: [], metadatosTransferidos: [], timers: [], mensajes: [] },
      ],
      transitions: [{ transition_id: actividadId + 10, process_id: actividadId, activity_id_source: actividadId, activity_id_destination: finId, transition_name: 'Continuar', levanta_form: false, tiene_timer: false, timers: [], reglasUsuario: [], reglasNegocio }],
    };
    const documentos = [{ doc_comun_id: docComun, process_id: actividadId, id_documento: 10, nombre_doc_comun: 'Formulario', nombre_documento: 'Documento', privado: false, compartido: false }];
    return prepararDiagramaComparacion(xml, tareas, documentos);
  }

  it('ignora identificadores de versión y resuelve referencias a documentos comunes', () => {
    const a = version('a', 'b', 't1', 1, 2, 100);
    const b = version('a', 'b', 't2', 20, 21, 200);
    expect(a.advertencias).toEqual([]);
    expect(b.advertencias).toEqual([]);
    expect(compararVersiones(a.diagrama, b.diagrama).diferencias).toEqual([]);
  });

  it('rechaza XML inválido', () => {
    expect(() => prepararDiagramaComparacion('<process-definition>', { activities: [], transitions: [] }, [])).toThrow();
  });

  it('ignora IDs técnicos de operandos y conserva las diferencias funcionales', () => {
    const regla = (izq: number, der: number, valor: string) => ({
      izq_id_operando: izq, der_id_operando: der, izq_id_metadato: 1983,
      id_operador_regla: 'rbc', operador: 'Contiene', der_valor_operando: valor,
    });
    const a = version('a', 'b', 't1', 1, 2, 100, [regla(101026, 101027, 'Valida')]);
    const b = version('a', 'b', 't2', 20, 21, 200, [regla(101174, 101175, 'Valida')]);
    const c = version('a', 'b', 't3', 30, 31, 300, [regla(101200, 101201, 'Rechaza')]);
    expect(compararVersiones(a.diagrama, b.diagrama).diferencias).toEqual([]);
    expect(compararVersiones(a.diagrama, c.diagrama).diferencias.some((d) => d.clase === 'transicion' && d.estado === 'modificado')).toBeTrue();
  });
});
