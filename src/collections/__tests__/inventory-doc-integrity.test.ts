import {
  releaseInventoryProcessing,
  releaseInventoryReversal,
  restoreStatusRaw,
  assertDeletableInventoryDoc,
  inventoryIntegrityFields,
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
