import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, Subject } from 'rxjs';
import { ComparadorVersionesComponent } from './comparador-versiones.component';
import { DiagramaService } from '../services/diagrama.service';

describe('ComparadorVersionesComponent', () => {
  const xml = (id: string, nombre: string) => `<process-definition><task-node id="${id}" name="${nombre}"/></process-definition>`;
  const actividad = (id: string, nombre: string, numero: number) => ({
    activity_id: numero, process_id: numero, activity_name: nombre, id_elemento: id,
    activitytype_id: 'tarea', activity_time: 1, timeunit_id: 'dias',
    usuariosPreAsignados: [], documentoComunActividad: [], metadatosDisponibles: [],
    metadatosTransferidos: [], timers: [], mensajes: [],
  });
  let service: jasmine.SpyObj<DiagramaService>;

  beforeEach(async () => {
    service = jasmine.createSpyObj<DiagramaService>('DiagramaService', ['obtenerVersionesProceso', 'obtenerTareasProceso', 'obtenerDocumentosComunProcesoSegunProcessId']);
    service.obtenerVersionesProceso.and.returnValue(of([
      { process_id: 10, version: 1, xml: xml('a', 'Revisar') },
      { process_id: 20, version: 2, xml: xml('b', 'Evaluar') },
    ]));
    service.obtenerDocumentosComunProcesoSegunProcessId.and.returnValue(of([]));
    service.obtenerTareasProceso.and.callFake((id) => of({ activities: [id === 10 ? actividad('a', 'Revisar', 1) : actividad('b', 'Evaluar', 2)], transitions: [] }));
    await TestBed.configureTestingModule({ imports: [ComparadorVersionesComponent], providers: [provideNoopAnimations(), { provide: DiagramaService, useValue: service }] }).compileComponents();
  });

  it('carga configuraciones de cada versión y permite vincular tareas renombradas', () => {
    const fixture = TestBed.createComponent(ComparadorVersionesComponent);
    const component = fixture.componentInstance as any;
    component.procesoActual = { id_proceso: 20, nombre_proceso: 'Proceso' };
    expect(component.seleccionDetalle()).toBe(component.resultado().diferencias[0]);
    expect(service.obtenerTareasProceso).toHaveBeenCalledWith(10);
    expect(service.obtenerTareasProceso).toHaveBeenCalledWith(20);
    expect(component.resultado().diferencias.map((d: any) => d.estado)).toEqual(['eliminado', 'agregado']);
    component.seleccionA.set('a'); component.seleccionB.set('b'); component.vincular();
    expect(component.resultado().diferencias[0].estado).toBe('modificado');
    expect(component.resultado().diferencias[0].cambios[0].campo).toBe('nombre');
    fixture.destroy();
  });

  it('ignora respuestas anteriores tras cambiar la selección', () => {
    const pendiente = new Subject<any>();
    service.obtenerTareasProceso.and.callFake((id) => id === 10 ? pendiente : of({ activities: [], transitions: [] }));
    const fixture = TestBed.createComponent(ComparadorVersionesComponent);
    const component = fixture.componentInstance as any;
    component.procesoActual = { id_proceso: 20, nombre_proceso: 'Proceso' };
    component.cambiar('anterior', 20);
    pendiente.next({ activities: [actividad('a', 'Revisar', 1)], transitions: [] });
    pendiente.complete();
    expect(component.resultado()).toBeNull();
    expect(component.error()).toContain('dos versiones distintas');
    fixture.destroy();
  });

  it('combina búsqueda y filtros, y permite recuperar la selección desde el diagrama', () => {
    const fixture = TestBed.createComponent(ComparadorVersionesComponent);
    const component = fixture.componentInstance as any;
    component.procesoActual = { id_proceso: 20, nombre_proceso: 'Proceso' };
    component.busqueda.set('A');
    component.filtroEstado.set('eliminado');
    component.filtroTipo.set('nodo');
    expect(component.diferenciasFiltradas().map((d: any) => d.anterior?.id)).toEqual(['a']);
    component.seleccionarElemento('b', 'posterior');
    expect(component.seleccionDetalle().posterior.id).toBe('b');
    expect(component.diferenciasFiltradas().length).toBe(2);
    component.seleccionA.set('a'); component.seleccionB.set('b'); component.vincular();
    component.busqueda.set('nombre');
    expect(component.diferenciasFiltradas()[0].estado).toBe('modificado');
    fixture.destroy();
  });

  it('genera propiedades comparables para elementos agregados y eliminados', () => {
    const fixture = TestBed.createComponent(ComparadorVersionesComponent);
    const component = fixture.componentInstance as any;
    component.procesoActual = { id_proceso: 20, nombre_proceso: 'Proceso' };
    const [eliminado, agregado] = component.resultado().diferencias;
    expect(component.camposDetalle(eliminado).find((c: any) => c.campo === 'nombre')).toEqual({ campo: 'nombre', anterior: 'Revisar', posterior: undefined });
    expect(component.camposDetalle(agregado).find((c: any) => c.campo === 'nombre')).toEqual({ campo: 'nombre', anterior: undefined, posterior: 'Evaluar' });
    fixture.destroy();
  });

  it('agrupa reglas por tipo y posición, incluyendo reglas faltantes y valores iguales', () => {
    const fixture = TestBed.createComponent(ComparadorVersionesComponent);
    const component = fixture.componentInstance as any;
    const diferencia = { clase: 'transicion', estado: 'modificado', cambios: [{
      campo: 'configuracion.reglasNegocio', anterior: [{ izq_id_metadato: 10, id_operador_regla: 'ctn' }, { izq_id_metadato: 20 }],
      posterior: [{ izq_id_metadato: 30, id_operador_regla: 'ctn' }],
    }, { campo: 'configuracion.reglasUsuario', anterior: [], posterior: [{ id_rol_der: 5 }] }] };
    const campos = component.camposDetalle(diferencia);
    expect(campos.filter((c: any) => c.nivel === 'grupo').map((c: any) => c.encabezado)).toEqual(['Reglas de negocio', 'Reglas de usuario']);
    expect(campos.filter((c: any) => c.nivel === 'regla').map((c: any) => c.encabezado)).toEqual(['Regla 1', 'Regla 2', 'Regla 1']);
    const metadatos = campos.find((c: any) => c.campo.endsWith('.1.izq_id_metadato'));
    expect(component.nombreCampo(metadatos.campo)).toBe('Metadato izquierdo');
    expect(component.valorRegla(metadatos.anterior, metadatos.campo, metadatos.reglaAnterior)).toBe('Metadato ID 20');
    expect(component.valorRegla(metadatos.posterior, metadatos.campo, metadatos.reglaPosterior)).toBe('Sin regla');
    expect(component.valoresIguales(metadatos.anterior, metadatos.posterior)).toBeFalse();
    const operador = campos.find((c: any) => c.campo.endsWith('.id_operador_regla'));
    expect(component.valorRegla(operador.anterior, operador.campo, operador.reglaAnterior)).toBe('Contiene');
    expect(component.valoresIguales(operador.anterior, operador.posterior)).toBeTrue();
    expect(component.valoresIguales({ a: 1, b: 2 }, { b: 2, a: 1 })).toBeTrue();
    fixture.destroy();
  });

  it('muestra dos diagramas con las diferencias resaltadas', async () => {
    const fixture = TestBed.createComponent(ComparadorVersionesComponent);
    fixture.componentInstance.procesoActual = { id_proceso: 20, nombre_proceso: 'Proceso' } as any;
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 150));
    fixture.detectChanges();
    const modal = document.querySelector('.ant-modal-content');
    expect(modal?.textContent).toContain('Agregados: 1');
    expect(modal?.textContent).toContain('Eliminados: 1');
    expect(modal?.querySelector('.ant-modal-footer')?.textContent).toContain('Ver en pantalla completa');
    expect(modal?.querySelector('.ant-modal-footer')?.textContent).toContain('Cerrar');
    expect(modal?.querySelector('[data-element-id="a"].comparacion-eliminado')).not.toBeNull();
    expect(modal?.querySelector('[data-element-id="b"].comparacion-agregado')).not.toBeNull();
    fixture.destroy();
  });

  it('muestra grupos de reglas y colores para valores cambiados y sin cambios', async () => {
    const fixture = TestBed.createComponent(ComparadorVersionesComponent);
    const component = fixture.componentInstance as any;
    component.procesoActual = { id_proceso: 20, nombre_proceso: 'Proceso' };
    fixture.detectChanges();
    await fixture.whenStable();
    component.seleccionDetalle.set({ clase: 'transicion', estado: 'modificado', anterior: { configuracion: {} }, posterior: { configuracion: {} }, cambios: [{
      campo: 'configuracion.reglasNegocio', anterior: [{ operador: 'contiene', der_valor_operando: 'Antes' }, { operador: 'es' }],
      posterior: [{ operador: 'contiene', der_valor_operando: 'Después' }],
    }] });
    fixture.detectChanges();
    const tabla = document.querySelector('.comparador__tabla');
    expect(tabla?.textContent).toContain('Reglas de negocio');
    expect(tabla?.textContent).toContain('Regla 2');
    expect(tabla?.textContent).toContain('Sin regla');
    expect(tabla?.querySelector('.comparador__valor-anterior')?.textContent).toContain('Antes');
    expect(tabla?.querySelector('.comparador__valor-posterior')?.textContent).toContain('Después');
    expect(tabla?.querySelector('.comparador__valor-igual')?.textContent).toContain('Contiene');
    fixture.destroy();
  });
});
