import { TestBed } from '@angular/core/testing';
import { BpmnBasePreviewComponent } from './bpmn-base-preview.component';

describe('marcadores de comparación BPMN', () => {
  it('representa y resalta nodos y transiciones de la versión', async () => {
    await TestBed.configureTestingModule({ imports: [BpmnBasePreviewComponent] }).compileComponents();
    const fixture = TestBed.createComponent(BpmnBasePreviewComponent);
    fixture.componentInstance.legacyXml = '<process-definition><task-node id="a" name="Primera" x="100" y="100"><transition id="t" to="b"/></task-node><task-node id="b" name="Segunda" x="300" y="100"/></process-definition>';
    fixture.componentInstance.diferencias = { a: 'eliminado', t: 'modificado', b: 'agregado' };
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 100));
    fixture.detectChanges();
    expect(fixture.componentInstance.errorMessage()).toBe('');
    expect(fixture.nativeElement.querySelector('[data-element-id="a"].comparacion-eliminado')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-element-id="t"].comparacion-modificado')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-element-id="b"].comparacion-agregado')).not.toBeNull();
    const modeler = (fixture.componentInstance as any).modeler;
    const canvas = modeler.get('canvas');
    const registry = modeler.get('elementRegistry');
    for (const id of ['a', 't']) {
      fixture.componentInstance.centrarElemento(id);
      const vista = canvas.viewbox();
      const elemento = registry.get(id);
      const puntos = elemento.waypoints;
      const centroX = puntos ? (Math.min(...puntos.map((p: any) => p.x)) + Math.max(...puntos.map((p: any) => p.x))) / 2 : elemento.x + elemento.width / 2;
      expect(vista.x + vista.width / 2).toBeCloseTo(centroX, 2);
    }
    fixture.destroy();
  });
});
