import type { ActividadTareaProceso, DocumentoComunProceso, TareasProcesoResponse, TransicionTareaProceso } from '../models/diagrama.model';
import { claveDeActividad } from './tareas-proceso.mapper';
import type { DiagramaComparacion, NodoComparacion, TransicionComparacion } from './comparar-versiones';

export interface DiagramaComparacionPreparado {
  readonly diagrama: DiagramaComparacion;
  readonly advertencias: readonly string[];
}

const TIPOS = ['start-state', 'task-node', 'decision', 'enlace-paralelo', 'regla-negocio', 'mensaje', 'timer', 'end-state', 'terminate-state'];
const IDS_INTERNOS = new Set([
  'process_id', 'activity_id', 'id_elemento', 'activity_name', 'activity_id_source', 'activity_id_destination',
  'transition_id', 'transition_name', 'id_timer_proceso', 'id_mensaje', 'id_regla_usuario', 'id_regla_negocio',
  'metadato_transferido_id',
  // Los operandos se recrean al versionar; su identidad no es funcional.
  'izq_id_operando', 'der_id_operando',
]);

function idLegacy(value: string | null): string {
  return (value ?? '').replace(/ /g, '_');
}

function normalizar(valor: unknown, documentos: ReadonlyMap<number, number>, advertencias: Set<string>): unknown {
  if (Array.isArray(valor)) {
    // Las colecciones del contrato son conjuntos de configuraciones, no secuencias del diagrama.
    return valor.map((item) => normalizar(item, documentos, advertencias))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  if (valor === null || typeof valor !== 'object') return valor;
  const resultado: Record<string, unknown> = {};
  for (const [clave, contenido] of Object.entries(valor as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) {
    if (IDS_INTERNOS.has(clave)) continue;
    if (clave.includes('doc_comun_id') && typeof contenido === 'number') {
      const idDocumento = documentos.get(contenido);
      if (idDocumento === undefined) {
        advertencias.add(`No se pudo resolver el documento común ${contenido}.`);
        resultado[clave] = `documento común ID ${contenido}`;
      } else {
        resultado[clave] = idDocumento;
      }
    } else {
      resultado[clave] = normalizar(contenido, documentos, advertencias);
    }
  }
  return resultado;
}

function configuracion(valor: ActividadTareaProceso | TransicionTareaProceso, docs: ReadonlyMap<number, number>, advertencias: Set<string>): Readonly<Record<string, unknown>> {
  return normalizar(valor, docs, advertencias) as Readonly<Record<string, unknown>>;
}

/** Adapta cada versión por separado. Nunca relaciona IDs de distintas versiones. */
export function prepararDiagramaComparacion(xml: string, tareas: TareasProcesoResponse, documentos: readonly DocumentoComunProceso[]): DiagramaComparacionPreparado {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror') || doc.documentElement.tagName !== 'process-definition') {
    throw new Error('El XML de la versión no es un diagrama de proceso válido.');
  }
  const advertencias = new Set<string>();
  const docs = new Map(documentos.map((item) => [item.doc_comun_id, item.id_documento]));
  const actividades = new Map<string, ActividadTareaProceso>();
  const actividadesAmbiguas = new Set<string>();
  for (const actividad of tareas.activities) {
    const id = claveDeActividad(actividad);
    if (!id) continue;
    if (actividades.has(id) || actividadesAmbiguas.has(id)) {
      actividades.delete(id);
      actividadesAmbiguas.add(id);
      advertencias.add(`Hay más de una configuración para el nodo ${id}.`);
    } else actividades.set(id, actividad);
  }
  const actividadPorId = new Map(tareas.activities.map((item) => [item.activity_id, claveDeActividad(item)]));
  const nodos: NodoComparacion[] = [];
  const transiciones: TransicionComparacion[] = [];
  const ids = new Set<string>();
  for (const elemento of Array.from(doc.documentElement.children)) {
    const tipo = elemento.tagName;
    if (!TIPOS.includes(tipo)) continue;
    const id = idLegacy(elemento.getAttribute('id'));
    if (!id || ids.has(id)) throw new Error('El diagrama contiene nodos sin identificador único.');
    ids.add(id);
    const actividad = actividades.get(id);
    if (!actividad) {
      advertencias.add(`No se encontró una identidad de actividad única para el nodo ${elemento.getAttribute('name') || id}; se excluyó de la comparación.`);
    }
    nodos.push({ id, identidad: actividad ? claveDeActividad(actividad) : undefined, tipo, nombre: actividad?.activity_name ?? elemento.getAttribute('name') ?? '', configuracion: actividad ? configuracion(actividad, docs, advertencias) : {} });
    for (const transicion of Array.from(elemento.getElementsByTagName('transition'))) {
      const transicionId = idLegacy(transicion.getAttribute('id'));
      const destino = idLegacy(transicion.getAttribute('to'));
      if (!transicionId || ids.has(transicionId) || !destino) throw new Error('El diagrama contiene transiciones sin identificador único o destino.');
      ids.add(transicionId);
      const nombre = transicion.getAttribute('name') ?? '';
      const candidatos = tareas.transitions.filter((t) => actividadPorId.get(t.activity_id_source) === id && actividadPorId.get(t.activity_id_destination) === destino);
      const porNombre = candidatos.filter((t) => (t.transition_name ?? '') === nombre);
      const detalle = candidatos.length === 1 ? candidatos[0] : porNombre.length === 1 ? porNombre[0] : undefined;
      if (!detalle) advertencias.add(`No se pudo asociar la configuración de la transición ${nombre || transicionId}.`);
      transiciones.push({ id: transicionId, origen: id, destino, nombre: detalle?.transition_name ?? nombre, configuracion: detalle ? configuracion(detalle, docs, advertencias) : {} });
    }
  }
  if (nodos.length === 0) throw new Error('El diagrama no contiene nodos que se puedan comparar.');
  for (const transicion of transiciones) {
    if (!nodos.some((nodo) => nodo.id === transicion.destino)) throw new Error(`La transición ${transicion.id} apunta a un nodo inexistente.`);
  }
  return { diagrama: { nodos, transiciones }, advertencias: [...advertencias] };
}
