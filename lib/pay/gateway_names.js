// Payment providers beside Stripe, by the name they carry in return addresses and on orders.
const GATEWAYS = ["square", "paypal"];

export const isGateway = (name) => GATEWAYS.includes(name);
export const gatewayNames = () => [...GATEWAYS];
