// Tests de KommoClient. El cliente usa `axios` (NO global.fetch), así que
// mockeamos axios: es callable `axios({...})` y además tiene `axios.post`.
jest.mock('axios', () => {
  const fn: any = jest.fn();
  fn.post = jest.fn();
  return { __esModule: true, default: fn };
});

import axios from 'axios';
import { KommoClient } from '../kommo-client';

const mockedAxios = axios as unknown as jest.Mock & { post: jest.Mock };

const baseConfig = {
  clientId: ' cid ',
  clientSecret: ' secret ',
  subdomain: 'miempresa.kommo.com', // debe quedar como 'miempresa'
  accessToken: ' tok-abcdefghijklmnop ',
  refreshToken: 'rt-123',
};

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('KommoClient — constructor', () => {
  it('trimea credenciales y normaliza el subdominio quitando .kommo.com', async () => {
    mockedAxios.mockResolvedValueOnce({ data: { name: 'Acc', id: 9 } });
    const client = new KommoClient({ ...baseConfig });
    await client.checkConnection();

    const call = mockedAxios.mock.calls[0][0];
    expect(call.url).toBe('https://miempresa.kommo.com/api/v4/account');
    expect(call.headers.Authorization).toBe('Bearer tok-abcdefghijklmnop');
  });
});

describe('KommoClient — makeRequest (GET/headers/URL)', () => {
  it('devuelve response.data en respuesta OK y arma headers correctos', async () => {
    mockedAxios.mockResolvedValueOnce({ data: { ok: true } });
    const client = new KommoClient({ ...baseConfig });

    const res = await client.checkConnection();

    expect(res).toEqual({ ok: true });
    const call = mockedAxios.mock.calls[0][0];
    expect(call.method).toBe('GET');
    expect(call.headers['Content-Type']).toBe('application/json');
    expect(call.headers.Accept).toBe('application/json');
  });

  it('lanza "Kommo API Error" ante 404 (rama de error no-401)', async () => {
    mockedAxios.mockRejectedValueOnce({ response: { status: 404, data: { detail: 'not found' } } });
    const client = new KommoClient({ ...baseConfig });

    await expect(client.getPipelines()).rejects.toThrow(
      'Kommo API Error: 404 - {"detail":"not found"}'
    );
  });

  it('lanza "Kommo API Error" ante 500 usando message si no hay response.data', async () => {
    mockedAxios.mockRejectedValueOnce({ response: { status: 500 }, message: 'boom' });
    const client = new KommoClient({ ...baseConfig });

    await expect(client.getChannels()).rejects.toThrow('Kommo API Error: 500 - boom');
  });

  it('getAccountInfo / getContactCustomFields / getLeadCustomFields arman el endpoint', async () => {
    mockedAxios
      .mockResolvedValueOnce({ data: { version: 'v4' } })
      .mockResolvedValueOnce({ data: { _embedded: { custom_fields: [] } } })
      .mockResolvedValueOnce({ data: { _embedded: { custom_fields: [] } } });
    const client = new KommoClient({ ...baseConfig });

    await client.getAccountInfo();
    await client.getContactCustomFields();
    await client.getLeadCustomFields();

    expect(mockedAxios.mock.calls[0][0].url).toContain('/account?with=');
    expect(mockedAxios.mock.calls[1][0].url).toContain('/contacts/custom_fields');
    expect(mockedAxios.mock.calls[2][0].url).toContain('/leads/custom_fields');
  });

  it('en POST parsea el body a data (createLeadCustomField)', async () => {
    mockedAxios.mockResolvedValueOnce({ data: { _embedded: { custom_fields: [] } } });
    const client = new KommoClient({ ...baseConfig });

    await client.createLeadCustomField({ name: 'Campo', type: 'text' });

    const call = mockedAxios.mock.calls[0][0];
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://miempresa.kommo.com/api/v4/leads/custom_fields');
    expect(call.data).toEqual([{ name: 'Campo', type: 'text' }]);
  });
});

describe('KommoClient — refresh token', () => {
  it('sin accessToken refresca vía OAuth y luego ejecuta el request', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: { access_token: 'nuevo', refresh_token: 'nr' },
    });
    mockedAxios.mockResolvedValueOnce({ data: { ok: 1 } });

    const client = new KommoClient({ ...baseConfig, accessToken: undefined });
    const res = await client.checkConnection();

    expect(res).toEqual({ ok: 1 });
    const oauthCall = mockedAxios.post.mock.calls[0];
    expect(oauthCall[0]).toBe('https://www.kommo.com/oauth2/access_token');
    expect(oauthCall[1]).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'rt-123' });
    // el request final debe llevar el token nuevo
    expect(mockedAxios.mock.calls[0][0].headers.Authorization).toBe('Bearer nuevo');
  });

  it('incluye redirect_uri en el refresh cuando está configurado', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { access_token: 'x', refresh_token: 'y' } });
    mockedAxios.mockResolvedValueOnce({ data: {} });

    const client = new KommoClient({ ...baseConfig, accessToken: undefined, redirectUri: 'https://cb' });
    await client.checkConnection();

    expect(mockedAxios.post.mock.calls[0][1]).toMatchObject({ redirect_uri: 'https://cb' });
  });

  it('sin accessToken ni refreshToken lanza "No hay refresh token configurado"', async () => {
    const client = new KommoClient({ ...baseConfig, accessToken: undefined, refreshToken: undefined });
    await expect(client.checkConnection()).rejects.toThrow('No hay refresh token configurado');
  });

  it('propaga error del OAuth como "Error al refrescar token"', async () => {
    mockedAxios.post.mockRejectedValueOnce({ response: { data: { error: 'bad' } } });
    const client = new KommoClient({ ...baseConfig, accessToken: undefined });

    await expect(client.checkConnection()).rejects.toThrow('Error al refrescar token: {"error":"bad"}');
  });

  it('ante 401 refresca y reintenta el request', async () => {
    mockedAxios
      .mockRejectedValueOnce({ response: { status: 401 } })
      .mockResolvedValueOnce({ data: { retry: true } });
    mockedAxios.post.mockResolvedValueOnce({ data: { access_token: 'r2', refresh_token: 'r3' } });

    const client = new KommoClient({ ...baseConfig });
    const res = await client.checkConnection();

    expect(res).toEqual({ retry: true });
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    expect(mockedAxios).toHaveBeenCalledTimes(2);
  });

  it('con useLongLivedToken el refresh devuelve el accessToken sin llamar OAuth (rama 401)', async () => {
    mockedAxios
      .mockRejectedValueOnce({ response: { status: 401 } })
      .mockResolvedValueOnce({ data: { ok: true } });

    const client = new KommoClient({ ...baseConfig, useLongLivedToken: true });
    const res = await client.checkConnection();

    expect(res).toEqual({ ok: true });
    expect(mockedAxios.post).not.toHaveBeenCalled();
  });
});

describe('KommoClient — createOrFindContact', () => {
  it('devuelve el id de un contacto existente hallado por búsqueda', async () => {
    mockedAxios.mockResolvedValueOnce({ data: { _embedded: { contacts: [{ id: 55 }] } } });
    const client = new KommoClient({ ...baseConfig });

    const id = await client.createOrFindContact({ email: 'a@b.com' });

    expect(id).toBe(55);
    expect(mockedAxios.mock.calls[0][0].url).toContain('/contacts?query=a%40b.com');
  });

  it('crea un contacto nuevo cuando la búsqueda no arroja resultados', async () => {
    mockedAxios
      .mockResolvedValueOnce({ data: { _embedded: { contacts: [] } } }) // búsqueda
      .mockResolvedValueOnce({ data: { _embedded: { contacts: [{ id: 77 }] } } }); // creación
    const client = new KommoClient({ ...baseConfig });

    const id = await client.createOrFindContact({ phone: '+58412' });

    expect(id).toBe(77);
    expect(mockedAxios.mock.calls[1][0].method).toBe('POST');
  });

  it('crea contacto sin búsqueda previa cuando no hay email ni teléfono', async () => {
    mockedAxios.mockResolvedValueOnce({ data: { _embedded: { contacts: [{ id: 88 }] } } });
    const client = new KommoClient({ ...baseConfig });

    const id = await client.createOrFindContact({ name: 'Solo Nombre' });

    expect(id).toBe(88);
    expect(mockedAxios).toHaveBeenCalledTimes(1); // no hubo GET de búsqueda
  });

  it('lanza error si la creación no devuelve contacto', async () => {
    mockedAxios
      .mockResolvedValueOnce({ data: { _embedded: { contacts: [] } } })
      .mockResolvedValueOnce({ data: { _embedded: { contacts: [] } } });
    const client = new KommoClient({ ...baseConfig });

    await expect(client.createOrFindContact({ email: 'x@y.com' })).rejects.toThrow(
      'No se pudo crear el contacto'
    );
  });
});

describe('KommoClient — createLead', () => {
  it('mapea contacts_id a _embedded.contacts y devuelve el id', async () => {
    mockedAxios.mockResolvedValueOnce({ data: { _embedded: { leads: [{ id: 900 }] } } });
    const client = new KommoClient({ ...baseConfig });

    const id = await client.createLead({ name: 'Lead X', contacts_id: [1, 2] });

    expect(id).toBe(900);
    const body = mockedAxios.mock.calls[0][0].data[0];
    expect(body._embedded.contacts).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it('lanza error si la respuesta no trae leads', async () => {
    mockedAxios.mockResolvedValueOnce({ data: { _embedded: { leads: [] } } });
    const client = new KommoClient({ ...baseConfig });

    await expect(client.createLead({ name: 'Lead' })).rejects.toThrow('No se pudo crear el lead');
  });
});

describe('KommoClient — sendWhatsAppTemplate', () => {
  it('usa el endpoint de template y NO propaga errores (los traga)', async () => {
    mockedAxios.mockRejectedValueOnce({ response: { status: 404 } });
    const client = new KommoClient({ ...baseConfig });

    await expect(
      client.sendWhatsAppTemplate({
        entity_id: 1,
        entity_type: 'contacts',
        message_type: 'template',
        template_id: 't1',
      })
    ).resolves.toBeUndefined();
  });

  it('usa el endpoint de mensajes para texto libre', async () => {
    mockedAxios.mockResolvedValueOnce({ data: {} });
    const client = new KommoClient({ ...baseConfig });

    await client.sendWhatsAppTemplate({
      entity_id: 2,
      entity_type: 'leads',
      message_type: 'text',
      text: 'hola',
    });

    expect(mockedAxios.mock.calls[0][0].url).toContain('/chats/messages');
  });
});

describe('KommoClient — createLeadAndSendWhatsApp', () => {
  it('encadena contacto + lead + whatsapp y retorna ambos ids', async () => {
    mockedAxios
      .mockResolvedValueOnce({ data: { _embedded: { contacts: [{ id: 10 }] } } }) // búsqueda contacto
      .mockResolvedValueOnce({ data: { _embedded: { leads: [{ id: 20 }] } } }) // crear lead
      .mockResolvedValueOnce({ data: {} }); // whatsapp
    const client = new KommoClient({ ...baseConfig });

    const res = await client.createLeadAndSendWhatsApp(
      { name: 'Lead' },
      { email: 'c@d.com' },
      'tmpl'
    );

    expect(res).toEqual({ leadId: 20, contactId: 10 });
  });

  it('propaga el error si falla algún paso del flujo (catch)', async () => {
    // La búsqueda de contacto falla con 500 -> createOrFindContact relanza -> catch del flujo
    mockedAxios.mockRejectedValueOnce({ response: { status: 500 }, message: 'boom' });
    const client = new KommoClient({ ...baseConfig });

    await expect(
      client.createLeadAndSendWhatsApp({ name: 'Lead' }, { email: 'c@d.com' }, 'tmpl')
    ).rejects.toThrow(/Kommo API Error/);
  });
});
