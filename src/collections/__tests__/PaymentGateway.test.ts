import paymentsGateway from '../PaymentGateway';
import { findField } from '../../__tests__/helpers';

describe('PaymentGateway', () => {
  it('slug formatSlug convierte name a kebab-case minúsculas', async () => {
    const hook = findField(paymentsGateway, 'slug').hooks.beforeChange[0];
    expect(await hook({ value: undefined, data: { name: 'Pago Movil' } })).toBe('pago-movil');
  });

  it('slug conserva value si no hay name', async () => {
    const hook = findField(paymentsGateway, 'slug').hooks.beforeChange[0];
    expect(await hook({ value: 'prev', data: {} })).toBe('prev');
  });

  it('access: read público, escritura por permisos', () => {
    const { access } = paymentsGateway;
    expect(access.read()).toBe(true);
    expect(access.update({ req: { user: { payments: { update: true } } } })).toBe(true);
    expect(access.delete({ req: { user: {} } })).toBeUndefined();
  });
});
