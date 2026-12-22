import {
  buildDefaultTransicionConfig,
  flagsDeComboTransicion,
  idOperadorReglaDe,
  normalizarTransicionConfig,
  operadorDesdeIdOperadorRegla,
  operadoresPorTipoDato,
  tieneCodigoOperador,
  TransicionOperador,
} from './transicion-config.model';
import { BpmnNodoKind } from './bpmn-elemento.model';

describe('combinaciones de salidas de transición', () => {
  it('salidas de reglaNegocio llevan reglas de negocio y no reglas de usuario (salvo tarea y mensaje)', () => {
    const destinosNegocio: BpmnNodoKind[] = [
      'fin',
      'finTerminate',
      'timer',
      'decision',
      'paralelo',
      'reglaNegocio',
    ];

    for (const destino of destinosNegocio) {
      const flags = flagsDeComboTransicion('reglaNegocio', destino);
      expect(flags.reglasNegocio).toBeTrue();
      expect(flags.reglasUsuario).toBeFalse();
    }
  });

  it('salidas de reglaNegocio a tarea y mensaje llevan reglas de negocio y de usuario', () => {
    for (const destino of ['tarea', 'mensaje'] as BpmnNodoKind[]) {
      const flags = flagsDeComboTransicion('reglaNegocio', destino);
      expect(flags.reglasNegocio).toBeTrue();
      expect(flags.reglasUsuario).toBeTrue();
    }
  });

  it('salidas de paralelo a tarea y mensaje llevan solo reglas de usuario', () => {
    for (const destino of ['tarea', 'mensaje'] as BpmnNodoKind[]) {
      const flags = flagsDeComboTransicion('paralelo', destino);
      expect(flags.reglasUsuario).toBeTrue();
      expect(flags.reglasNegocio).toBeFalse();
    }
  });

  it('salidas de paralelo sin reglas hacia otros destinos', () => {
    const flags = flagsDeComboTransicion('paralelo', 'fin');
    expect(flags.reglasNegocio).toBeFalse();
    expect(flags.reglasUsuario).toBeFalse();
  });

  it('salidas de decisión siempre requieren timer y acción, sin reglas de negocio', () => {
    const destinos: BpmnNodoKind[] = [
      'fin',
      'finTerminate',
      'tarea',
      'mensaje',
      'timer',
      'reglaNegocio',
      'decision',
      'paralelo',
    ];

    for (const destino of destinos) {
      const flags = flagsDeComboTransicion('decision', destino);
      expect(flags.requiereTimer).withContext(`decision->${destino}`).toBeTrue();
      expect(flags.accion).withContext(`decision->${destino}`).toBeTrue();
      expect(flags.reglasNegocio).withContext(`decision->${destino}`).toBeFalse();
    }
  });

  it('solo tarea y mensaje admiten reglas de usuario desde decisión', () => {
    for (const destino of ['timer', 'fin', 'finTerminate', 'reglaNegocio', 'decision', 'paralelo'] as BpmnNodoKind[]) {
      expect(flagsDeComboTransicion('decision', destino).reglasUsuario)
        .withContext(`decision->${destino}`)
        .toBeFalse();
    }
  });
});

describe('normalizarTransicionConfig', () => {
  it('descarta reglas de usuario en reglaNegocio->fin', () => {
    const config = {
      ...buildDefaultTransicionConfig(),
      reglasUsuario: [
        {
          idCargo: 1,
          idDocumento: 1,
          idMetadato: 'x',
          interpretacion: 'texto' as const,
          idMetadatoValor: null,
        },
      ],
    };

    const normalizada = normalizarTransicionConfig('reglaNegocio', 'fin', config);
    expect(normalizada.reglasUsuario.length).toBe(0);
  });

  it('descarta reglas de negocio en decision->timer sin tocar los checks', () => {
    const config = {
      ...buildDefaultTransicionConfig(),
      reglasNegocio: [
        {
          idDocumento: 1,
          idMetadato: 'x',
          operador: 'contiene' as const,
          fuenteValor: 'valor' as const,
          valorTexto: 'A',
          idDocumentoValor: null,
          idMetadatoValor: null,
        },
      ],
    };

    const normalizada = normalizarTransicionConfig('decision', 'timer', config);
    expect(normalizada.reglasNegocio.length).toBe(0);
    expect(normalizada.requiereTimer).toBeFalse();
    expect(normalizada.accionRequerida).toBeFalse();
  });

  it('devuelve la misma referencia si no hay cambios', () => {
    const config = buildDefaultTransicionConfig();
    expect(normalizarTransicionConfig('inicio', 'tarea', config)).toBe(config);
  });
});

describe('operadores de reglas de negocio', () => {
  it('mapea todos los id_operador_regla al operador correcto', () => {
    const esperados: readonly (readonly [string, TransicionOperador])[] = [
      ['ctn', 'contiene'],
      ['nct', 'noContiene'],
      ['exc', 'esExactamente'],
      ['esf', 'es'],
      ['ant', 'esAnterior'],
      ['pos', 'esPosterior'],
      ['myq', 'mayorQue'],
      ['mnq', 'menorQue'],
      ['igq', 'igualQue'],
      ['dtd', 'distintoDe'],
      ['sco', 'contiene'],
      ['snc', 'noContiene'],
      ['see', 'esExactamente'],
      ['smy', 'mayorQue'],
      ['smn', 'menorQue'],
      ['syi', 'mayorIgualQue'],
      ['sni', 'menorIgualQue'],
      ['cbc', 'contiene'],
      ['cbn', 'noContiene'],
      ['cbe', 'esExactamente'],
      ['che', 'esExactamente'],
      ['rbc', 'contiene'],
      ['rbn', 'noContiene'],
      ['rbe', 'esExactamente'],
      ['rct', 'contiene'],
      ['rnc', 'noContiene'],
      ['rex', 'esExactamente'],
      ['coc', 'contiene'],
      ['con', 'noContiene'],
      ['coe', 'esExactamente'],
    ];

    for (const [id, operador] of esperados) {
      expect(operadorDesdeIdOperadorRegla(id)).withContext(id).toBe(operador);
    }
  });

  it('es insensible a mayúsculas y devuelve null para ids desconocidos', () => {
    expect(operadorDesdeIdOperadorRegla('CTN')).toBe('contiene');
    expect(operadorDesdeIdOperadorRegla('xxx')).toBeNull();
    expect(operadorDesdeIdOperadorRegla(null)).toBeNull();
    expect(operadorDesdeIdOperadorRegla('')).toBeNull();
  });

  it('filtra operadores por tipo de dato', () => {
    expect(operadoresPorTipoDato('ALF').map((o) => o.value)).toEqual([
      'contiene',
      'noContiene',
      'esExactamente',
    ]);
    expect(operadoresPorTipoDato('FEC').map((o) => o.value)).toEqual([
      'es',
      'esAnterior',
      'esPosterior',
    ]);
    expect(operadoresPorTipoDato('NUM').map((o) => o.value)).toEqual([
      'mayorQue',
      'menorQue',
      'igualQue',
      'distintoDe',
    ]);
    expect(operadoresPorTipoDato('CHK').map((o) => o.value)).toEqual(['esExactamente']);
    expect(operadoresPorTipoDato('SIS').map((o) => o.value)).toEqual([
      'contiene',
      'noContiene',
      'esExactamente',
      'mayorQue',
      'menorQue',
      'mayorIgualQue',
      'menorIgualQue',
    ]);
  });

  it('retorna lista vacía cuando el tipo es desconocido o no tiene códigos', () => {
    expect(operadoresPorTipoDato(null)).toEqual([]);
    expect(operadoresPorTipoDato('desconocido')).toEqual([]);
    expect(operadoresPorTipoDato('ADJ')).toEqual([]);
  });

  it('tieneCodigoOperador distingue tipos con y sin código', () => {
    expect(tieneCodigoOperador('ALF')).toBeTrue();
    expect(tieneCodigoOperador('sis')).toBeTrue();
    expect(tieneCodigoOperador('ADJ')).toBeFalse();
    expect(tieneCodigoOperador(null)).toBeFalse();
  });

  it('idOperadorReglaDe devuelve el código de tipo + operador o null', () => {
    expect(idOperadorReglaDe('ALF', 'contiene')).toBe('ctn');
    expect(idOperadorReglaDe('NUM', 'distintoDe')).toBe('dtd');
    expect(idOperadorReglaDe('SIS', 'mayorIgualQue')).toBe('syi');
    expect(idOperadorReglaDe('ALF', 'mayorQue')).toBeNull();
    expect(idOperadorReglaDe('ADJ', 'contiene')).toBeNull();
    expect(idOperadorReglaDe('ALF', null)).toBeNull();
  });
});
