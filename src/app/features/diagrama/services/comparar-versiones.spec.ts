import { compararVersiones, DiagramaComparacion } from './comparar-versiones';

describe('compararVersiones', () => {
  const anterior: DiagramaComparacion = {
    nodos: [
      { id: 'a', identidad: 'stable-a', tipo: 'tarea', nombre: 'Revisar', configuracion: { duracion: 2 } },
      { id: 'b', identidad: 'stable-b', tipo: 'tarea', nombre: 'Aprobar', configuracion: {} },
    ],
    transiciones: [{ id: 't1', origen: 'a', destino: 'b', nombre: 'Sí', configuracion: {} }],
  };

  it('relaciona por id_elemento y detecta cambios de configuración', () => {
    const posterior: DiagramaComparacion = {
      nodos: [
        { id: 'x', identidad: 'stable-a', tipo: 'tarea', nombre: 'Revisar', configuracion: { duracion: 3 } },
        { id: 'y', identidad: 'stable-b', tipo: 'tarea', nombre: 'Aprobar', configuracion: {} },
      ],
      transiciones: [{ id: 't2', origen: 'x', destino: 'y', nombre: 'Sí', configuracion: {} }],
    };
    const resultado = compararVersiones(anterior, posterior);
    expect(resultado.diferencias.length).toBe(1);
    expect(resultado.diferencias[0].cambios).toEqual([{ campo: 'configuracion.duracion', anterior: 2, posterior: 3 }]);
  });

  it('permite vincular manualmente una tarea renombrada', () => {
    const posterior: DiagramaComparacion = {
      nodos: [{ id: 'x', identidad: 'otro', tipo: 'tarea', nombre: 'Evaluar', configuracion: { duracion: 2 } }],
      transiciones: [],
    };
    const resultado = compararVersiones(anterior, posterior, [{ anterior: 'a', posterior: 'x' }]);
    expect(resultado.diferencias.some((d) => d.estado === 'modificado' && d.cambios.some((c) => c.campo === 'nombre'))).toBeTrue();
  });

  it('no empareja automáticamente nombres duplicados', () => {
    const duplicados: DiagramaComparacion = {
      nodos: [{ id: 'x', identidad: 'x', tipo: 'tarea', nombre: 'Revisar', configuracion: {} }, { id: 'y', identidad: 'y', tipo: 'tarea', nombre: 'Revisar', configuracion: {} }],
      transiciones: [],
    };
    expect(compararVersiones(anterior, duplicados).vinculosNodos).toEqual([]);
  });

  it('compara tareas homónimas por id_elemento, detectando formulario y metadatos', () => {
    const construir = (posterior: boolean): DiagramaComparacion => ({
      nodos: ['id-uno', 'id-dos'].map((identidad, i) => ({
        id: `${posterior ? 'b' : 'a'}${i}`, identidad, tipo: 'task-node', nombre: 'Registro de datos',
        configuracion: {
          documentoComunActividad: [{ doc_comun_id: posterior ? 818 : 74 }],
          metadatosDisponibles: posterior ? [{ id_documento: 818, id_metadato: 1027 }] : [],
        },
      })),
      transiciones: [],
    });
    const resultado = compararVersiones(construir(false), construir(true));
    expect(resultado.diferencias.length).toBe(2);
    expect(resultado.diferencias.every((d) => d.estado === 'modificado')).toBeTrue();
    expect(resultado.diferencias[0].cambios.map((c) => c.campo)).toEqual([
      'configuracion.documentoComunActividad', 'configuracion.metadatosDisponibles',
    ]);
    expect(compararVersiones(construir(true), construir(true)).diferencias).toEqual([]);
  });

  it('no afirma que un nodo es agregado cuando falta identidad en la versión anterior', () => {
    const a: DiagramaComparacion = { nodos: [{ id: 'a', tipo: 'tarea', nombre: 'Sin identidad', configuracion: {} }], transiciones: [] };
    const b: DiagramaComparacion = { nodos: [{ id: 'b', identidad: 'estable', tipo: 'tarea', nombre: 'Otro', configuracion: {} }], transiciones: [] };
    expect(compararVersiones(a, b).diferencias).toEqual([]);
  });

  it('detecta cambios funcionales en las reglas de negocio', () => {
    const regla = (valor: string): DiagramaComparacion => ({
      nodos: [
        { id: 'a', identidad: 'a', tipo: 'tarea', nombre: 'A', configuracion: {} },
        { id: 'b', identidad: 'b', tipo: 'tarea', nombre: 'B', configuracion: {} },
      ],
      transiciones: [{ id: 't', origen: 'a', destino: 'b', nombre: '', configuracion: { reglasNegocio: [{ valor, operador: 'Contiene' }] } }],
    });
    expect(compararVersiones(regla('Valida'), regla('Rechaza')).diferencias[0].estado).toBe('modificado');
  });
});
