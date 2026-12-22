/** Datos independientes del lienzo para comparar dos versiones. */
export interface NodoComparacion {
  readonly id: string;
  /** Identidad estable informada por obtenerTareasProceso; id es solo del lienzo. */
  readonly identidad?: string;
  readonly tipo: string;
  readonly nombre: string;
  readonly configuracion: Readonly<Record<string, unknown>>;
}

export interface TransicionComparacion {
  readonly id: string;
  readonly origen: string;
  readonly destino: string;
  readonly nombre: string;
  readonly configuracion: Readonly<Record<string, unknown>>;
}

export interface DiagramaComparacion {
  readonly nodos: readonly NodoComparacion[];
  readonly transiciones: readonly TransicionComparacion[];
}

export interface VinculoComparacion {
  readonly anterior: string;
  readonly posterior: string;
}

export interface CambioCampo {
  readonly campo: string;
  readonly anterior: unknown;
  readonly posterior: unknown;
}

export interface DiferenciaComparacion {
  readonly clase: 'nodo' | 'transicion';
  readonly estado: 'agregado' | 'eliminado' | 'modificado';
  readonly anterior?: NodoComparacion | TransicionComparacion;
  readonly posterior?: NodoComparacion | TransicionComparacion;
  readonly cambios: readonly CambioCampo[];
}

export interface ResultadoComparacion {
  readonly diferencias: readonly DiferenciaComparacion[];
  readonly vinculosNodos: readonly VinculoComparacion[];
  readonly vinculosTransiciones: readonly VinculoComparacion[];
}

function valorComparable(valor: unknown): string {
  if (Array.isArray(valor)) {
    return JSON.stringify(valor.map(valorComparable));
  }
  if (valor !== null && typeof valor === 'object') {
    return JSON.stringify(Object.entries(valor as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([clave, contenido]) => [clave, valorComparable(contenido)]));
  }
  return JSON.stringify(valor ?? null);
}

function compararCampos(
  anterior: Readonly<Record<string, unknown>>,
  posterior: Readonly<Record<string, unknown>>,
  prefijo = '',
): CambioCampo[] {
  const cambios: CambioCampo[] = [];
  for (const campo of new Set([...Object.keys(anterior), ...Object.keys(posterior)])) {
    const a = anterior[campo];
    const b = posterior[campo];
    if (valorComparable(a) === valorComparable(b)) continue;
    const nombre = prefijo ? `${prefijo}.${campo}` : campo;
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
      cambios.push(...compararCampos(a as Record<string, unknown>, b as Record<string, unknown>, nombre));
    } else {
      cambios.push({ campo: nombre, anterior: a, posterior: b });
    }
  }
  return cambios;
}

function vincular<T extends { readonly id: string }>(
  anteriores: readonly T[], posteriores: readonly T[], manuales: readonly VinculoComparacion[],
  clave: (item: T, lado: 'anterior' | 'posterior') => string | null,
  compatibles: (a: T, b: T) => boolean,
): VinculoComparacion[] {
  const usadosA = new Set<string>();
  const usadosB = new Set<string>();
  const vinculos: VinculoComparacion[] = [];
  for (const vinculo of manuales) {
    const a = anteriores.find((item) => item.id === vinculo.anterior);
    const b = posteriores.find((item) => item.id === vinculo.posterior);
    if (!a || !b || usadosA.has(a.id) || usadosB.has(b.id) || !compatibles(a, b)) {
      throw new Error('La vinculación manual no es válida o contiene elementos repetidos.');
    }
    usadosA.add(a.id);
    usadosB.add(b.id);
    vinculos.push(vinculo);
  }
  for (const a of anteriores) {
    if (usadosA.has(a.id)) continue;
    const k = clave(a, 'anterior');
    if (k === null) continue;
    const candidatosA = anteriores.filter((item) => !usadosA.has(item.id) && clave(item, 'anterior') === k);
    const candidatosB = posteriores.filter((item) => !usadosB.has(item.id) && clave(item, 'posterior') === k);
    if (candidatosA.length === 1 && candidatosB.length === 1 && compatibles(a, candidatosB[0])) {
      usadosA.add(a.id);
      usadosB.add(candidatosB[0].id);
      vinculos.push({ anterior: a.id, posterior: candidatosB[0].id });
    }
  }
  return vinculos;
}

/** No usa IDs entre versiones; los IDs solo identifican elementos dentro de cada versión. */
export function compararVersiones(
  anterior: DiagramaComparacion,
  posterior: DiagramaComparacion,
  manualesNodos: readonly VinculoComparacion[] = [],
  manualesTransiciones: readonly VinculoComparacion[] = [],
): ResultadoComparacion {
  const nodosA = anterior.nodos.filter((nodo) => nodo.identidad);
  const nodosB = posterior.nodos.filter((nodo) => nodo.identidad);
  const nodos = vincular(nodosA, nodosB, manualesNodos,
    (nodo) => nodo.identidad ?? null, () => true);
  const mapaNodos = new Map(nodos.map((v) => [v.anterior, v.posterior]));
  const extremos = (t: TransicionComparacion, lado: 'anterior' | 'posterior'): string | null => {
    const origen = lado === 'anterior' ? mapaNodos.get(t.origen) : t.origen;
    const destino = lado === 'anterior' ? mapaNodos.get(t.destino) : t.destino;
    return origen && destino ? JSON.stringify([origen, destino]) : null;
  };
  const identidadesA = new Set(nodosA.map((nodo) => nodo.id));
  const identidadesB = new Set(nodosB.map((nodo) => nodo.id));
  const transicionesA = anterior.transiciones.filter((t) => identidadesA.has(t.origen) && identidadesA.has(t.destino));
  const transicionesB = posterior.transiciones.filter((t) => identidadesB.has(t.origen) && identidadesB.has(t.destino));
  const porNombre = vincular(transicionesA, transicionesB, manualesTransiciones,
    (t, lado) => {
      const clave = extremos(t, lado);
      return clave === null ? null : JSON.stringify([clave, t.nombre.trim()]);
    }, () => true);
  const transiciones = vincular(transicionesA, transicionesB, porNombre, extremos, () => true);
  const diferencias: DiferenciaComparacion[] = [];

  function registrar<T extends NodoComparacion | TransicionComparacion>(
    clase: 'nodo' | 'transicion', listaA: readonly T[], listaB: readonly T[], vinculos: readonly VinculoComparacion[],
  ): void {
    const idsA = new Set(vinculos.map((v) => v.anterior));
    const idsB = new Set(vinculos.map((v) => v.posterior));
    // Sin identidad en el otro lado no se puede descartar que sea el mismo elemento.
    const posteriorIncompleto = posterior.nodos.some((nodo) => !nodo.identidad);
    const anteriorIncompleto = anterior.nodos.some((nodo) => !nodo.identidad);
    for (const a of listaA) if (!idsA.has(a.id) && !posteriorIncompleto) diferencias.push({ clase, estado: 'eliminado', anterior: a, cambios: [] });
    for (const b of listaB) if (!idsB.has(b.id) && !anteriorIncompleto) diferencias.push({ clase, estado: 'agregado', posterior: b, cambios: [] });
    for (const vinculo of vinculos) {
      const a = listaA.find((item) => item.id === vinculo.anterior)!;
      const b = listaB.find((item) => item.id === vinculo.posterior)!;
      const cambios = compararCampos({ nombre: a.nombre, configuracion: a.configuracion }, { nombre: b.nombre, configuracion: b.configuracion });
      if (clase === 'nodo' && 'tipo' in a && 'tipo' in b && a.tipo !== b.tipo) {
        cambios.push({ campo: 'tipo', anterior: a.tipo, posterior: b.tipo });
      }
      if (clase === 'transicion') {
        const ta = a as unknown as TransicionComparacion;
        const tb = b as unknown as TransicionComparacion;
        if (mapaNodos.get(ta.origen) !== tb.origen) cambios.push({ campo: 'origen', anterior: ta.origen, posterior: tb.origen });
        if (mapaNodos.get(ta.destino) !== tb.destino) cambios.push({ campo: 'destino', anterior: ta.destino, posterior: tb.destino });
      }
      if (cambios.length) diferencias.push({ clase, estado: 'modificado', anterior: a, posterior: b, cambios });
    }
  }
  registrar('nodo', nodosA, nodosB, nodos);
  registrar('transicion', transicionesA, transicionesB, transiciones);
  return { diferencias, vinculosNodos: nodos, vinculosTransiciones: transiciones };
}
