export type ExternalProcessorDisclosure = {
  name: string;
  where: string;
  hosts: string[];
  bindings: string[];
  adapterFiles: string[];
  receives: string;
  when: string;
};
