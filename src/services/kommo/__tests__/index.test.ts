// Cubre los re-exports del barrel. Sin env KOMMO_*, el singleton queda deshabilitado.
import * as kommo from '../index';

it('re-exporta KommoClient, KommoIntegrationService y el singleton', () => {
  expect(typeof kommo.KommoClient).toBe('function');
  expect(typeof kommo.KommoIntegrationService).toBe('function');
  expect(kommo.kommoIntegration).toBeInstanceOf(kommo.KommoIntegrationService);
});
