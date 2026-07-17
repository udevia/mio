// Mock del cliente para no hacer HTTP real. Los métodos de diagnóstico que el
// constructor dispara (checkConnection, getChannels, ...) devuelven promesas
// resueltas para que las cadenas .then() del constructor no exploten.
jest.mock('../kommo-client', () => ({
  KommoClient: jest.fn().mockImplementation(() => ({
    checkConnection: jest.fn().mockResolvedValue({ name: 'Acc', id: 1 }),
    getAccountInfo: jest.fn().mockResolvedValue({ version: 'v4' }),
    getChannels: jest.fn().mockResolvedValue({ _embedded: { channels: [] } }),
    getPipelines: jest.fn().mockResolvedValue({ _embedded: { pipelines: [] } }),
    getContactCustomFields: jest.fn().mockResolvedValue({ _embedded: { custom_fields: [] } }),
    createOrFindContact: jest.fn().mockResolvedValue(111),
    createLead: jest.fn().mockResolvedValue(222),
  })),
}));

import payload from 'payload';
import { KommoClient } from '../kommo-client';
import { KommoIntegrationService } from '../kommo-integration';

const MockedKommoClient = KommoClient as unknown as jest.Mock;

const ENABLING_ENV = {
  KOMMO_CLIENT_ID: 'cid',
  KOMMO_CLIENT_SECRET: 'sec',
  KOMMO_SUBDOMAIN: 'empresa',
  KOMMO_ACCESS_TOKEN: 'tok',
};

let savedEnv: NodeJS.ProcessEnv;

beforeEach(() => {
  savedEnv = { ...process.env };
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  MockedKommoClient.mockClear();
});

afterEach(async () => {
  process.env = savedEnv;
  // dejar correr las cadenas async del constructor para no ensuciar otros tests
  await new Promise((r) => setImmediate(r));
});

// Limpia todas las KOMMO_* del entorno
const clearKommoEnv = () => {
  Object.keys(process.env)
    .filter((k) => k.startsWith('KOMMO_'))
    .forEach((k) => delete process.env[k]);
};

// Devuelve la instancia mock del KommoClient creada por el último `new`
const lastClient = () =>
  MockedKommoClient.mock.results[MockedKommoClient.mock.results.length - 1].value;

describe('KommoIntegrationService — configuración', () => {
  it('con config incompleta NO instancia el cliente (integración deshabilitada)', () => {
    clearKommoEnv();
    const svc = new KommoIntegrationService();

    expect(MockedKommoClient).not.toHaveBeenCalled();
    // processOrder debe salir temprano sin tocar payload
    return expect(svc.processOrder({ id: '1', number: '100' })).resolves.toBeUndefined();
  });

  it('con config completa instancia el cliente', () => {
    clearKommoEnv();
    Object.assign(process.env, ENABLING_ENV);
    new KommoIntegrationService();

    expect(MockedKommoClient).toHaveBeenCalledTimes(1);
    const passedConfig = MockedKommoClient.mock.calls[0][0];
    expect(passedConfig).toMatchObject({ clientId: 'cid', subdomain: 'empresa' });
  });
});

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));
};

describe('KommoIntegrationService — diagnósticos del constructor', () => {
  beforeEach(() => {
    clearKommoEnv();
    Object.assign(process.env, ENABLING_ENV);
  });

  it('imprime diagnósticos cuando checkConnection y los endpoints devuelven datos', async () => {
    MockedKommoClient.mockImplementationOnce(() => ({
      checkConnection: jest.fn().mockResolvedValue({ name: 'Acc', id: 1 }),
      getAccountInfo: jest.fn().mockResolvedValue({ version: 'v4', amojo_id: 'a1' }),
      getChannels: jest.fn().mockResolvedValue({ _embedded: { channels: [{ name: 'C', id: 1, title: 'T', type: 'wa' }] } }),
      getPipelines: jest.fn().mockResolvedValue({ _embedded: { pipelines: [{ name: 'P', id: 1, _embedded: { statuses: [{ name: 'S', id: 2 }] } }] } }),
      getContactCustomFields: jest.fn().mockResolvedValue({ _embedded: { custom_fields: [{ name: 'F', id: 1, code: 'X' }] } }),
      createOrFindContact: jest.fn(),
      createLead: jest.fn(),
    }));

    new KommoIntegrationService();
    await flush();
    // Basta con que las cadenas .then hayan corrido sin lanzar
    expect(MockedKommoClient).toHaveBeenCalledTimes(1);
  });

  it('captura errores de los endpoints de diagnóstico (.catch)', async () => {
    MockedKommoClient.mockImplementationOnce(() => ({
      checkConnection: jest.fn().mockResolvedValue({ name: 'Acc', id: 1 }),
      getAccountInfo: jest.fn().mockRejectedValue(new Error('acc')),
      getChannels: jest.fn().mockRejectedValue(new Error('ch')),
      getPipelines: jest.fn().mockRejectedValue(new Error('pi')),
      getContactCustomFields: jest.fn().mockRejectedValue(new Error('cf')),
      createOrFindContact: jest.fn(),
      createLead: jest.fn(),
    }));

    new KommoIntegrationService();
    await flush();
    expect(MockedKommoClient).toHaveBeenCalledTimes(1);
  });

  it('captura el error si checkConnection falla', async () => {
    MockedKommoClient.mockImplementationOnce(() => ({
      checkConnection: jest.fn().mockRejectedValue(new Error('conn fail')),
      createOrFindContact: jest.fn(),
      createLead: jest.fn(),
    }));

    new KommoIntegrationService();
    await flush();
    expect(MockedKommoClient).toHaveBeenCalledTimes(1);
  });
});

describe('KommoIntegrationService — processOrder', () => {
  beforeEach(() => {
    clearKommoEnv();
    Object.assign(process.env, ENABLING_ENV);
  });

  const baseOrder = {
    id: 'o1',
    number: '100',
    total: 50,
    user: { name: 'Juan Perez', email: 'juan@mail.com', phone: '04121234567' },
    invoice: { dni: 'V-123' },
    address: { address: 'Calle 1' },
    exchange: { price: 40 },
    products: [{ product: { title: 'Agua' }, quantity: 2, price: 5 }],
  };

  it('crea contacto y lead con los datos transformados de la orden', async () => {
    const svc = new KommoIntegrationService();
    await svc.processOrder({ ...baseOrder });

    const client = lastClient();
    expect(client.createOrFindContact).toHaveBeenCalledTimes(1);
    expect(client.createLead).toHaveBeenCalledTimes(1);

    const contact = client.createOrFindContact.mock.calls[0][0];
    expect(contact.name).toBe('Juan Perez');
    expect(contact.first_name).toBe('Juan');
    expect(contact.last_name).toBe('Perez');
    expect(contact.email).toBe('juan@mail.com');
    // formatPhone: 04121234567 -> quita 0 -> 4121234567 (10 dígitos) -> +58...
    expect(contact.phone).toBe('+584121234567');

    const lead = client.createLead.mock.calls[0][0];
    expect(lead.name).toBe('Orden 100 - Juan Perez');
    expect(lead.price).toBe(50);
    expect(lead._embedded.contacts).toEqual([{ id: 111 }]);
    // lista de productos entre los custom fields
    const productsField = lead.custom_fields_values.find((f: any) =>
      f.values[0].value?.toString().includes('Agua')
    );
    expect(productsField).toBeTruthy();
  });

  it('puebla la orden vía payload.findByID cuando llegan solo IDs', async () => {
    const findByID = jest
      .spyOn(payload, 'findByID')
      .mockResolvedValue({ ...baseOrder } as any);

    const svc = new KommoIntegrationService();
    // user como string -> needsPopulation = true
    await svc.processOrder({ id: 'o1', number: '100', user: 'someId', total: 50 });

    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'ordenes', id: 'o1', depth: 2 })
    );
    expect(lastClient().createLead).toHaveBeenCalled();
  });

  it('usa guestInfo cuando no hay user (prioridad de getClientInfo)', async () => {
    const svc = new KommoIntegrationService();
    await svc.processOrder({
      id: 'o2',
      number: '200',
      total: 30,
      guestInfo: { name: 'Maria Lopez', email: 'maria@mail.com', phone: '+584241112233' },
      products: [],
    });

    const contact = lastClient().createOrFindContact.mock.calls[0][0];
    expect(contact.name).toBe('Maria Lopez');
    expect(contact.email).toBe('maria@mail.com');
    expect(contact.phone).toBe('+584241112233');
  });

  it('usa invoice como fallback, maneja orden sin productos y formatea teléfono largo', async () => {
    const svc = new KommoIntegrationService();
    await svc.processOrder({
      id: 'o3',
      number: '300',
      total: 0,
      // sin user ni guestInfo -> cae al fallback de invoice
      invoice: { name: 'Inv Cliente', email: 'inv@mail.com', phone: '584121234567', dni: 'V-9' },
      // sin products -> formatProducts retorna 'Sin productos'
    });

    const contact = lastClient().createOrFindContact.mock.calls[0][0];
    expect(contact.name).toBe('Inv Cliente');
    expect(contact.email).toBe('inv@mail.com');
    // formatPhone: 12 dígitos sin '+' -> se antepone '+'
    expect(contact.phone).toBe('+584121234567');
  });

  it('sin user/guest/invoice usa cliente por defecto y teléfono vacío', async () => {
    const svc = new KommoIntegrationService();
    await svc.processOrder({ id: 'o4', number: '400', total: 0 });

    const contact = lastClient().createOrFindContact.mock.calls[0][0];
    expect(contact.name).toBe('Cliente');
    expect(contact.phone).toBe('');
  });

  it('no revienta si createOrFindContact falla (error crítico capturado)', async () => {
    const svc = new KommoIntegrationService();
    lastClient().createOrFindContact.mockRejectedValueOnce(new Error('kommo caido'));

    await expect(svc.processOrder({ ...baseOrder })).resolves.toBeUndefined();
    expect(lastClient().createLead).not.toHaveBeenCalled();
  });
});
