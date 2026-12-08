/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_HUSHDICE_ADDRESS?: string;
  /** Optional read RPC; defaults to https://ethereum-sepolia-rpc.publicnode.com */
  readonly VITE_SEPOLIA_RPC?: string;
}
