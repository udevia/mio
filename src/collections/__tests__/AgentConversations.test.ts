import AgentConversations from '../AgentConversations';
import { getHook } from '../../__tests__/helpers';

const a = (fn: any, user: any) => fn({ req: { user } });

describe('AgentConversations', () => {
  it('slug', () => expect(AgentConversations.slug).toBe('agent-conversations'));

  it('acceso requiere usuario; no-admin pasa, admin gateado por CRM', async () => {
    expect(await a(AgentConversations.access!.read!, undefined)).toBe(false);
    expect(await a(AgentConversations.access!.read!, { id: 'u1' })).toBe(true);
    expect(await a(AgentConversations.access!.create!, undefined)).toBe(false);
    expect(await a(AgentConversations.access!.create!, { id: 'u1' })).toBe(true);
    expect(await a(AgentConversations.access!.update!, undefined)).toBe(false);
    expect(await a(AgentConversations.access!.delete!, undefined)).toBe(false);
    expect(await a(AgentConversations.access!.delete!, { id: 'u1' })).toBe(true);
    // admin: gateado por permiso CRM
    expect(await a(AgentConversations.access!.read!, { collection: 'admins', role: { permissions: { crm: { read: true } } } })).toBe(true);
    expect(await a(AgentConversations.access!.read!, { collection: 'admins', role: { permissions: {} } })).toBe(false);
  });

  it('hidden depende de showAI', () => {
    const hidden = AgentConversations.admin!.hidden as any;
    expect(hidden({ user: { collection: 'vendedores' } })).toBe(true);
    expect(hidden({ user: { collection: 'admins', role: { menuVisibility: { showAI: true } } } })).toBe(false);
  });

  it('beforeChange calcula messageCount', async () => {
    const hook = getHook(AgentConversations, 'beforeChange');
    const out = await hook({ data: { messages: [1, 2, 3] }, operation: 'update' } as any);
    expect(out.messageCount).toBe(3);
    // sin messages no rompe
    const out2 = await hook({ data: {}, operation: 'create' } as any);
    expect(out2.messageCount).toBeUndefined();
  });
});
