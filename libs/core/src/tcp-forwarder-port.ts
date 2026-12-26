export type TcpForwarder = (input: { listenPort: number; targetHost: string; targetPort: number }) => Promise<{ close: () => void }>;
