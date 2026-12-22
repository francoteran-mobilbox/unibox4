import { ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, OnDestroy, Output, QueryList, ViewChildren, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzSpinModule } from 'ng-zorro-antd/spin';
import { forkJoin, Subscription } from 'rxjs';
import { BpmnBasePreviewComponent } from './bpmn-base-preview.component';
import { DiagramaService } from '../services/diagrama.service';
import type { ProcesoConfiguracion, VersionProceso } from '../models/diagrama.model';
import { compararVersiones, type CambioCampo, type DiferenciaComparacion, type VinculoComparacion } from '../services/comparar-versiones';
import { prepararDiagramaComparacion, type DiagramaComparacionPreparado } from '../services/diagrama-comparacion.adapter';
import { operadorDesdeIdOperadorRegla, TRANSICION_OPERADOR_OPTIONS } from '../models/transicion-config.model';

interface FilaComparacion extends CambioCampo {
  readonly encabezado?: string;
  readonly nivel?: 'grupo' | 'regla';
  readonly reglaAnterior?: Record<string, unknown> | null;
  readonly reglaPosterior?: Record<string, unknown> | null;
}

@Component({
  selector: 'app-comparador-versiones',
  imports: [FormsModule, NzAlertModule, NzButtonModule, NzModalModule, NzSelectModule, NzSpinModule, BpmnBasePreviewComponent],
  templateUrl: './comparador-versiones.component.html',
  styleUrl: './comparador-versiones.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComparadorVersionesComponent implements OnDestroy {
  private readonly service = inject(DiagramaService);
  private listaSub?: Subscription;
  private datosSub?: Subscription;
  private secuencia = 0;
  protected readonly proceso = signal<ProcesoConfiguracion | null>(null);
  protected readonly versiones = signal<readonly VersionProceso[]>([]);
  protected readonly anteriorId = signal<number | null>(null);
  protected readonly posteriorId = signal<number | null>(null);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  protected readonly anterior = signal<DiagramaComparacionPreparado | null>(null);
  protected readonly posterior = signal<DiagramaComparacionPreparado | null>(null);
  protected readonly vinculosNodos = signal<readonly VinculoComparacion[]>([]);
  protected readonly vinculosTransiciones = signal<readonly VinculoComparacion[]>([]);
  protected readonly tipoVinculo = signal<'nodo' | 'transicion'>('nodo');
  protected readonly seleccionA = signal<string | null>(null);
  protected readonly seleccionB = signal<string | null>(null);
  protected readonly seleccionDetalle = signal<DiferenciaComparacion | null>(null);
  protected readonly busqueda = signal('');
  protected readonly filtroEstado = signal('todos');
  protected readonly filtroTipo = signal('todos');
  protected readonly pantallaCompleta = signal(false);
  protected readonly vinculosVisibles = false;
  protected readonly nombresDocumentos = signal<Record<number, string>>({});
  protected readonly nombresMetadatos = signal<Record<string, string>>({});
  private readonly metadatosSolicitados = new Set<number>();
  @ViewChildren(BpmnBasePreviewComponent) private readonly visores?: QueryList<BpmnBasePreviewComponent>;

  @Output() readonly cerrado = new EventEmitter<void>();
  @Input() cargos: readonly { readonly value: string; readonly label: string }[] = [];
  @Input() usuarios: readonly { readonly value: string; readonly label: string }[] = [];
  @Input() set procesoActual(value: ProcesoConfiguracion | null) {
    this.listaSub?.unsubscribe();
    this.datosSub?.unsubscribe();
    this.secuencia++;
    this.proceso.set(value);
    this.versiones.set([]);
    this.anterior.set(null);
    this.posterior.set(null);
    this.nombresDocumentos.set({});
    this.nombresMetadatos.set({});
    this.metadatosSolicitados.clear();
    this.error.set('');
    if (!value) return;
    this.cargando.set(true);
    this.listaSub = this.service.obtenerVersionesProceso(value.id_proceso).subscribe({
      next: (items) => {
        const lista = [...items].sort((a, b) => a.version - b.version);
        this.versiones.set(lista);
        if (lista.length < 2) {
          this.cargando.set(false);
          this.error.set('Se necesitan al menos dos versiones para comparar.');
          return;
        }
        this.anteriorId.set(lista[lista.length - 2].process_id);
        this.posteriorId.set(lista[lista.length - 1].process_id);
        this.cargar();
      },
      error: () => { this.cargando.set(false); this.error.set('No fue posible cargar las versiones.'); },
    });
  }

  protected readonly resultado = computed(() => {
    const a = this.anterior();
    const b = this.posterior();
    return a && b ? compararVersiones(a.diagrama, b.diagrama, this.vinculosNodos(), this.vinculosTransiciones()) : null;
  });
  protected readonly marcadoresA = computed(() => this.marcadores('anterior'));
  protected readonly marcadoresB = computed(() => this.marcadores('posterior'));
  protected readonly conteos = computed(() => {
    const diferencias = this.resultado()?.diferencias ?? [];
    return {
      agregados: diferencias.filter((d) => d.estado === 'agregado').length,
      eliminados: diferencias.filter((d) => d.estado === 'eliminado').length,
      modificados: diferencias.filter((d) => d.estado === 'modificado').length,
    };
  });
  protected readonly diferenciasFiltradas = computed(() => {
    const texto = this.busqueda().trim().toLocaleLowerCase();
    return (this.resultado()?.diferencias ?? []).filter((d) => {
      if (this.filtroEstado() !== 'todos' && d.estado !== this.filtroEstado()) return false;
      if (this.filtroTipo() !== 'todos' && d.clase !== this.filtroTipo()) return false;
      const campos = this.camposDetalle(d);
      return !texto || [d.anterior?.nombre, d.posterior?.nombre, d.anterior?.id, d.posterior?.id,
        ...campos.flatMap((c) => [c.campo, this.nombreCampo(c.campo)])]
        .some((valor) => valor?.toLocaleLowerCase().includes(texto));
    });
  });
  protected readonly xmlA = computed(() => this.versiones().find((v) => v.process_id === this.anteriorId())?.xml ?? '');
  protected readonly xmlB = computed(() => this.versiones().find((v) => v.process_id === this.posteriorId())?.xml ?? '');
  protected readonly pendientesA = computed(() => this.pendientes('eliminado'));
  protected readonly pendientesB = computed(() => this.pendientes('agregado'));

  private marcadores(lado: 'anterior' | 'posterior'): Record<string, 'agregado' | 'eliminado' | 'modificado'> {
    const marcados: Record<string, 'agregado' | 'eliminado' | 'modificado'> = {};
    for (const diferencia of this.resultado()?.diferencias ?? []) {
      const elemento = diferencia[lado];
      if (elemento) marcados[elemento.id] = diferencia.estado;
    }
    return marcados;
  }

  private pendientes(estado: 'eliminado' | 'agregado') {
    return (this.resultado()?.diferencias ?? []).filter((d) => d.estado === estado && d.clase === this.tipoVinculo())
      .map((d) => estado === 'eliminado' ? d.anterior! : d.posterior!);
  }

  protected cambiar(lado: 'anterior' | 'posterior', id: number): void {
    if (lado === 'anterior') this.anteriorId.set(id); else this.posteriorId.set(id);
    this.cargar();
  }

  private cargar(): void {
    this.datosSub?.unsubscribe();
    const turno = ++this.secuencia;
    this.metadatosSolicitados.clear();
    const a = this.versiones().find((v) => v.process_id === this.anteriorId());
    const b = this.versiones().find((v) => v.process_id === this.posteriorId());
    this.anterior.set(null); this.posterior.set(null); this.vinculosNodos.set([]); this.vinculosTransiciones.set([]);
    this.seleccionDetalle.set(null); this.error.set('');
    if (!a || !b || a.process_id === b.process_id || a.version >= b.version) {
      this.cargando.set(false);
      this.error.set('Selecciona dos versiones distintas, con la anterior a la izquierda.');
      return;
    }
    if (!a.xml?.trim() || !b.xml?.trim()) {
      this.cargando.set(false); this.error.set('Una de las versiones no tiene XML disponible.'); return;
    }
    this.cargando.set(true);
    this.datosSub = forkJoin({
      tareasA: this.service.obtenerTareasProceso(a.process_id), docsA: this.service.obtenerDocumentosComunProcesoSegunProcessId(a.process_id),
      tareasB: this.service.obtenerTareasProceso(b.process_id), docsB: this.service.obtenerDocumentosComunProcesoSegunProcessId(b.process_id),
    }).subscribe({
      next: ({ tareasA, docsA, tareasB, docsB }) => {
        if (turno !== this.secuencia) return;
        try {
          this.nombresDocumentos.set(Object.fromEntries([...docsA, ...docsB].map((doc) => [doc.id_documento, doc.nombre_doc_comun || doc.nombre_documento || `Documento ID ${doc.id_documento}`])));
          this.anterior.set(prepararDiagramaComparacion(a.xml, tareasA, docsA));
          this.posterior.set(prepararDiagramaComparacion(b.xml, tareasB, docsB));
          this.seleccionarDiferencia(this.resultado()?.diferencias[0] ?? null);
        } catch (err) {
          this.anterior.set(null); this.posterior.set(null);
          this.error.set(err instanceof Error ? err.message : 'No se pudo interpretar el diagrama.');
        }
        this.cargando.set(false);
      },
      error: () => { if (turno === this.secuencia) { this.cargando.set(false); this.error.set('No se pudo cargar la configuración de ambas versiones.'); } },
    });
  }

  protected vincular(): void {
    const a = this.seleccionA(); const b = this.seleccionB();
    if (!a || !b) return;
    const listaA = this.pendientesA(); const listaB = this.pendientesB();
    const nodoA = listaA.find((item) => item.id === a);
    const nodoB = listaB.find((item) => item.id === b);
    if (!nodoA || !nodoB) return;
    if (this.tipoVinculo() === 'nodo' && 'tipo' in nodoA && 'tipo' in nodoB && nodoA.tipo !== nodoB.tipo) {
      this.error.set('Solo se pueden vincular nodos del mismo tipo.'); return;
    }
    this.error.set('');
    const vinculo = { anterior: a, posterior: b };
    if (this.tipoVinculo() === 'nodo') {
      this.vinculosNodos.update((items) => [...items, vinculo]);
      this.vinculosTransiciones.set([]);
    } else this.vinculosTransiciones.update((items) => [...items, vinculo]);
    this.seleccionA.set(null); this.seleccionB.set(null); this.seleccionDetalle.set(null);
  }

  protected quitarVinculo(tipo: 'nodo' | 'transicion', vinculo: VinculoComparacion): void {
    if (tipo === 'nodo') {
      this.vinculosNodos.update((items) => items.filter((v) => v !== vinculo));
      this.vinculosTransiciones.set([]);
    } else this.vinculosTransiciones.update((items) => items.filter((v) => v !== vinculo));
    this.seleccionDetalle.set(null);
  }

  protected seleccionarElemento(id: string, lado: 'anterior' | 'posterior'): void {
    const diferencia = this.resultado()?.diferencias.find((d) => d[lado]?.id === id) ?? null;
    if (diferencia && !this.diferenciasFiltradas().includes(diferencia)) {
      this.busqueda.set(''); this.filtroEstado.set('todos'); this.filtroTipo.set('todos');
    }
    this.seleccionarDiferencia(diferencia);
  }

  protected seleccionarDesdeLista(diferencia: DiferenciaComparacion): void {
    this.seleccionarDiferencia(diferencia);
    const visores = this.visores?.toArray();
    if (diferencia.anterior) visores?.[0]?.centrarElemento(diferencia.anterior.id);
    if (diferencia.posterior) visores?.[1]?.centrarElemento(diferencia.posterior.id);
  }

  protected seleccionarDiferencia(diferencia: DiferenciaComparacion | null): void {
    this.seleccionDetalle.set(diferencia);
    const campos = diferencia?.estado === 'modificado' ? [...diferencia.cambios,
      ...(['reglasNegocio', 'reglasUsuario'] as const).map((campo) => ({ campo, anterior: diferencia.anterior?.configuracion[campo], posterior: diferencia.posterior?.configuracion[campo] }))] : Object.entries((diferencia?.anterior ?? diferencia?.posterior)?.configuracion ?? {})
      .map(([campo, valor]) => ({ campo, anterior: valor, posterior: undefined }));
    for (const cambio of campos) {
      if (!/metadatosDisponibles|reglasNegocio|reglasUsuario/.test(cambio.campo)) continue;
      for (const item of [...this.comoLista(cambio.anterior), ...this.comoLista(cambio.posterior)]) {
        for (const valor of [item['id_documento'], item['izq_doc_comun_id'], item['der_doc_comun_id'], item['id_doc_izq']]) {
        if (valor === null || valor === undefined) continue;
        const id = Number(valor);
        if (!Number.isFinite(id) || this.metadatosSolicitados.has(id)) continue;
        this.metadatosSolicitados.add(id);
        const turno = this.secuencia;
        this.service.obtenerMetadatosRequeridosDocumento(id).subscribe({
          next: (metadatos) => { if (turno !== this.secuencia) return; this.nombresMetadatos.update((actual) => ({
            ...actual, ...Object.fromEntries(metadatos.map((m) => [`${id}:${m.codigo_bloque ?? ''}:${m.id_metadato}`, m.nombre_metadato])),
          })); },
          error: () => { if (turno === this.secuencia) this.metadatosSolicitados.delete(id); },
        });
        }
      }
    }
  }

  protected camposDetalle(diferencia: DiferenciaComparacion): readonly FilaComparacion[] {
    if (diferencia.estado === 'modificado') {
      const cambios = [...diferencia.cambios];
      if (diferencia.clase === 'transicion') {
        for (const clave of ['reglasUsuario', 'reglasNegocio']) {
          const campo = `configuracion.${clave}`;
          const anterior = diferencia.anterior?.configuracion[clave];
          const posterior = diferencia.posterior?.configuracion[clave];
          if (!cambios.some((cambio) => cambio.campo === campo) && (this.comoLista(anterior).length || this.comoLista(posterior).length)) cambios.push({ campo, anterior, posterior });
        }
      }
      return this.desglosarReglas(cambios, diferencia.clase);
    }
    const elemento = diferencia.posterior ?? diferencia.anterior;
    if (!elemento) return [];
    const propiedades: Record<string, unknown> = { nombre: elemento.nombre };
    if ('tipo' in elemento) propiedades['tipo'] = elemento.tipo;
    if ('origen' in elemento) { propiedades['origen'] = elemento.origen; propiedades['destino'] = elemento.destino; }
    for (const [clave, valor] of Object.entries(elemento.configuracion)) propiedades[`configuracion.${clave}`] = valor;
    return this.desglosarReglas(Object.entries(propiedades).map(([campo, valor]) => ({
      campo, anterior: diferencia.anterior ? valor : undefined, posterior: diferencia.posterior ? valor : undefined,
    })), diferencia.clase);
  }

  private desglosarReglas(cambios: readonly CambioCampo[], clase: DiferenciaComparacion['clase']): FilaComparacion[] {
    return cambios.flatMap((cambio) => {
      if (clase !== 'transicion' || !/^(configuracion\.)?(reglasNegocio|reglasUsuario)$/.test(cambio.campo)) return [cambio];
      const anterior = this.comoLista(cambio.anterior);
      const posterior = this.comoLista(cambio.posterior);
      if (!anterior.length && !posterior.length) return [cambio];
      const filas: FilaComparacion[] = [{ campo: `${cambio.campo}.__grupo`, anterior: null, posterior: null,
        encabezado: cambio.campo.endsWith('reglasUsuario') ? 'Reglas de usuario' : 'Reglas de negocio', nivel: 'grupo' }];
      for (let i = 0; i < Math.max(anterior.length, posterior.length); i++) {
        const a = anterior[i] ?? null;
        const b = posterior[i] ?? null;
        filas.push({ campo: `${cambio.campo}.${i}.__regla`, anterior: null, posterior: null, encabezado: `Regla ${i + 1}`, nivel: 'regla' });
        const claves = [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])];
        for (const clave of claves) filas.push({ campo: `${cambio.campo}.${i}.${clave}`, anterior: a?.[clave], posterior: b?.[clave], reglaAnterior: a, reglaPosterior: b });
      }
      return filas;
    });
  }

  protected valoresIguales(anterior: unknown, posterior: unknown): boolean {
    const normalizar = (valor: unknown): unknown => {
      if (valor === undefined || valor === null || valor === '') return null;
      if (Array.isArray(valor)) return valor.map(normalizar);
      if (typeof valor === 'object') return Object.fromEntries(Object.entries(valor as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([clave, contenido]) => [clave, normalizar(contenido)]));
      return valor;
    };
    return JSON.stringify(normalizar(anterior)) === JSON.stringify(normalizar(posterior));
  }

  protected hayValor(valor: unknown): boolean {
    return valor !== null && valor !== undefined && valor !== '' && (!Array.isArray(valor) || valor.length > 0);
  }

  protected valorRegla(valor: unknown, campo: string, datos: Record<string, unknown> | null | undefined): string {
    if (datos === null) return 'Sin regla';
    const clave = campo.split('.').pop() ?? campo;
    if (valor !== null && valor !== undefined && ['izq_id_metadato', 'der_id_metadato', 'id_met_izq', 'id_met_der'].includes(clave)) {
      const izquierda = clave === 'izq_id_metadato' || clave === 'id_met_izq';
      const documento = izquierda ? datos?.['izq_doc_comun_id'] ?? datos?.['id_doc_izq'] : datos?.['der_doc_comun_id'];
      const bloque = izquierda ? datos?.['izq_codigo_bloque'] ?? datos?.['codigo_bloq_izq'] : datos?.['der_codigo_bloque'] ?? datos?.['codigo_bloq_der'];
      return this.nombreMetadato({ id_documento: documento, codigo_bloque: bloque, id_metadato: valor });
    }
    if (clave === 'id_operador_regla' && typeof valor === 'string') {
      const operador = operadorDesdeIdOperadorRegla(valor);
      return TRANSICION_OPERADOR_OPTIONS.find((opcion) => opcion.value === operador)?.label ?? valor;
    }
    return this.formatearValor(valor, clave);
  }

  protected comoLista(valor: unknown): Record<string, unknown>[] {
    return Array.isArray(valor) ? valor.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object') : [];
  }

  protected nombreCampo(campo: string): string {
    const etiquetas: Record<string, string> = {
      nombre: 'Nombre', tipo: 'Tipo de nodo', origen: 'Origen', destino: 'Destino',
      documentoComunActividad: 'Formulario asociado', metadatosDisponibles: 'Metadatos seleccionados',
      activity_time: 'Duración', timeunit_id: 'Unidad de duración', id_rol: 'Cargo',
      funcionality: 'Funcionalidad', mensajes: 'Mensajes', timers: 'Timers', reglasUsuario: 'Reglas de usuario', reglasNegocio: 'Reglas de negocio',
      izq_id_metadato: 'Metadato izquierdo', der_id_metadato: 'Metadato derecho', id_met_izq: 'Metadato izquierdo', id_met_der: 'Metadato derecho',
      izq_doc_comun_id: 'Formulario izquierdo', der_doc_comun_id: 'Formulario derecho', id_doc_izq: 'Formulario izquierdo',
      id_operador_regla: 'Operador', operador: 'Operador', der_valor_operando: 'Valor derecho', id_rol_der: 'Cargo derecho',
      izq_codigo_bloque: 'Bloque izquierdo', der_codigo_bloque: 'Bloque derecho', codigo_bloq_izq: 'Bloque izquierdo', codigo_bloq_der: 'Bloque derecho',
      izq_es_doc: 'Izquierda es documento', der_es_doc: 'Derecha es documento', campo_valor2: 'Interpretación del valor derecho',
      izq_id_tipo_dato: 'Tipo de dato izquierdo', der_id_tipo_dato: 'Tipo de dato derecho', id_tipo_dato: 'Tipo de dato',
      izq_id_bloque: 'ID de bloque izquierdo', der_id_bloque: 'ID de bloque derecho', id_bloq_izq: 'ID de bloque izquierdo', id_bloq_der: 'ID de bloque derecho',
    };
    const clave = campo.replace(/^configuracion\./, '');
    if (clave.startsWith('reglasNegocio.') || clave.startsWith('reglasUsuario.')) {
      const propiedad = clave.split('.').pop() ?? clave;
      return etiquetas[propiedad] ?? propiedad.replace(/_/g, ' ');
    }
    return etiquetas[clave] ?? clave.replace(/_/g, ' ');
  }

  protected nombreDocumento(id: unknown): string {
    const numero = Number(id);
    return this.nombresDocumentos()[numero] ?? `Documento ID ${id}`;
  }

  protected nombreMetadato(item: Record<string, unknown>): string {
    const clave = `${item['id_documento']}:${item['codigo_bloque'] ?? ''}:${item['id_metadato']}`;
    return this.nombresMetadatos()[clave] ?? `Metadato ID ${item['id_metadato']}`;
  }

  protected metadatoEnLista(item: Record<string, unknown>, lista: unknown): boolean {
    return this.comoLista(lista).some((otro) => otro['id_documento'] === item['id_documento'] &&
      otro['id_metadato'] === item['id_metadato'] && otro['codigo_bloque'] === item['codigo_bloque']);
  }

  protected formatearValor(valor: unknown, campo = ''): string {
    if (valor === null || valor === undefined || valor === '') return 'Sin valor';
    if (typeof valor === 'boolean') return valor ? 'Sí' : 'No';
    if (Array.isArray(valor)) return valor.length ? valor.map((v, i) => `${i + 1}. ${this.formatearValor(v)}`).join('\n') : 'Sin elementos';
    if (typeof valor === 'object') {
      return Object.entries(valor as Record<string, unknown>)
        .map(([clave, contenido]) => `${this.nombreCampo(clave)}: ${this.formatearValor(contenido, clave)}`).join(' · ');
    }
    const clave = campo.split('.').pop() ?? campo;
    if (['id_rol', 'id_rol_der'].includes(clave)) return this.cargos.find((c) => c.value === String(valor))?.label ?? `Cargo ID ${valor}`;
    if (clave === 'id_usuario') return this.usuarios.find((u) => u.value === String(valor))?.label ?? `Usuario ID ${valor}`;
    if (['id_documento', 'doc_comun_id', 'izq_doc_comun_id', 'der_doc_comun_id', 'id_doc_izq'].includes(clave)) return this.nombreDocumento(valor);
    if (clave === 'operador') return TRANSICION_OPERADOR_OPTIONS.find((opcion) => opcion.value === valor)?.label ?? String(valor);
    return String(valor);
  }

  protected async alternarPantallaCompleta(): Promise<void> {
    try {
      if (this.pantallaCompleta()) await document.exitFullscreen();
      else await document.querySelector<HTMLElement>('.cdk-overlay-container')?.requestFullscreen();
    } catch { this.error.set('No fue posible cambiar a pantalla completa.'); }
  }

  @HostListener('document:fullscreenchange')
  protected alCambiarPantallaCompleta(): void {
    this.pantallaCompleta.set(document.fullscreenElement?.classList.contains('cdk-overlay-container') ?? false);
    setTimeout(() => this.visores?.forEach((visor) => visor.notificarResize()));
  }

  protected label(elemento: { readonly nombre: string; readonly id: string }): string {
    return `${elemento.nombre || 'Sin nombre'} · ${elemento.id}`;
  }

  protected cerrar(): void { if (this.pantallaCompleta()) void document.exitFullscreen(); this.listaSub?.unsubscribe(); this.datosSub?.unsubscribe(); this.secuencia++; this.cerrado.emit(); }
  ngOnDestroy(): void { if (this.pantallaCompleta()) void document.exitFullscreen(); this.listaSub?.unsubscribe(); this.datosSub?.unsubscribe(); }
}
