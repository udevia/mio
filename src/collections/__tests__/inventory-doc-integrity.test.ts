import {
  releaseInventoryProcessing,
  releaseInventoryReversal,
  restoreStatusRaw,
  assertDeletableInventoryDoc,
  inventoryIntegrityFields,
  inventoryErrorMessage,
  reglaNegocio,
  envolver,
  assertDocumentLifecycle,
} from '../inventory-doc-integrity';
import { makeMockPayload, makeReq } from '../../__tests__/helpers';

function reqWithModel(model: any) {
  return makeReq(makeMockPayload({ collections: { receptions: { Model: model } } }));
}

describe('inventory-doc-integrity — releases tolerantes a fallo', () => {
  it('release de aplicación no lanza si el updateOne falla (solo loguea)', async () => {
    const model = { updateOne: jest.fn().mockRejectedValue(new Error('down')) };
    await expect(releaseInventoryProcessing(reqWithModel(model), 'receptions', 'x1')).resolves.toBeUndefined();
  });

  it('release de reversión no lanza si el updateOne falla (solo loguea)', async () => {
    const model = { updateOne: jest.fn().mockRejectedValue(new Error('down')) };
    await expect(releaseInventoryReversal(reqWithModel(model), 'receptions', 'x1')).resolves.toBeUndefined();
  });

  it('restoreStatusRaw setea el status y no lanza si el updateOne falla', async () => {
    const ok = { updateOne: jest.fn().mockResolvedValue({}) };
    await restoreStatusRaw(reqWithModel(ok), 'receptions', 'x1', 'completed');
    expect(ok.updateOne).toHaveBeenCalledWith({ _id: 'x1' }, { $set: { status: 'completed' } });

    const bad = { updateOne: jest.fn().mockRejectedValue(new Error('down')) };
    await expect(restoreStatusRaw(reqWithModel(bad), 'receptions', 'x1', 'completed')).resolves.toBeUndefined();
  });
});

describe('inventory-doc-integrity — assertDeletableInventoryDoc', () => {
  it('permite eliminar si el doc ya no existe', async () => {
    const model = { findById: jest.fn().mockResolvedValue(null) };
    await expect(assertDeletableInventoryDoc(reqWithModel(model), 'receptions', 'x', 'un doc')).resolves.toBeUndefined();
  });
});

describe('inventory-doc-integrity — campos', () => {
  it('los flags solo se muestran cuando tienen valor y no son editables', () => {
    for (const field of inventoryIntegrityFields as any[]) {
      expect(field.access.update()).toBe(false);
      expect(field.admin.condition({ [field.name]: new Date() })).toBe(true);
      expect(field.admin.condition({})).toBe(false);
      expect(field.admin.condition(undefined)).toBe(false);
    }
  });
});

describe('inventoryErrorMessage — no repite el producto', () => {
  it('deja pasar el mensaje del motor tal cual (ya nombra producto y almacen)', () => {
    const err = new Error("Stock insuficiente en el almacen 'MAIN' para procesar la salida de 999 unidades del producto 'VINAGRE HEINZ 500ML'.");
    const msg = inventoryErrorMessage(err, '654a8f868fd905152cf8ff45');
    expect(msg).toBe(err.message);
    // El ObjectId NO debe aparecer: prefijarlo repetia el producto y volvia el
    // mensaje ilegible para el operador.
    expect(msg).not.toContain('654a8f868fd905152cf8ff45');
  });

  it('sin mensaje utilizable, nombra el producto y avisa que la causa se desconoce', () => {
    expect(inventoryErrorMessage(null, 'p1', 'Vinagre')).toBe(
      'No se pudo aplicar el movimiento de inventario del producto "Vinagre": causa desconocida.'
    );
    expect(inventoryErrorMessage({ message: '   ' }, 'p1')).toBe(
      'No se pudo aplicar el movimiento de inventario del producto p1: causa desconocida.'
    );
  });
});

describe('status HTTP de los errores', () => {
  // Payload usa `err.status || 500` (express/middleware/errorHandler). Sin status, un
  // error del cliente (cantidad negativa, stock insuficiente) salia como 500.
  it('una regla de negocio es 400, no 500', () => {
    const err = reglaNegocio('La cantidad debe ser mayor a 0.');
    expect(err.status).toBe(400);
    expect(err.message).toBe('La cantidad debe ser mayor a 0.');
    expect(err).toBeInstanceOf(Error);
  });

  it('un envoltorio de rollback hereda el status de su causa', () => {
    // Causa de negocio → sigue siendo culpa del cliente.
    expect(envolver('Error procesando traspaso: sin stock', reglaNegocio('sin stock')).status).toBe(400);
    // Falla inesperada (sin status) → 500, que es lo que debe alertar en monitoreo.
    expect(envolver('Error procesando traspaso: boom', new Error('boom')).status).toBe(500);
    expect(envolver('sin causa', null).status).toBe(500);
    expect(envolver('status basura', { status: 'no-numero' }).status).toBe(500);
  });

  it('los guards de ciclo de vida salen como 400', () => {
    const casos: Array<[any, any]> = [
      [{ status: 'draft' }, { status: 'cancelled' }],
      [{ status: 'draft' }, { status: 'completed' }],
      [{ status: 'cancelled' }, { status: 'draft' }],
    ];
    for (const [data, originalDoc] of casos) {
      try {
        assertDocumentLifecycle({ data, originalDoc, operation: 'update' });
        throw new Error('deberia haber lanzado');
      } catch (e: any) {
        expect(e.status).toBe(400);
      }
    }
  });
});
