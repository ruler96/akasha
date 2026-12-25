export type LaunchctlResult = { succeeded: boolean; stderr: string };
export type RunLaunchctl = (args: string[]) => Promise<LaunchctlResult>;
