"use client";

import { useCallback, useEffect, useState } from "react";
import { createWalletClient, custom, type Address, type WalletClient } from "viem";
import { baseSepolia } from "viem/chains";

type Eip1193 = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, fn: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, fn: (...args: unknown[]) => void) => void;
};

declare global {
  interface Window {
    ethereum?: Eip1193;
  }
}

export const BASE_SEPOLIA_ID = 84532;
const BASE_SEPOLIA_PARAMS = {
  chainId: "0x14a34",
  chainName: "Base Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: ["https://sepolia.base.org"],
  blockExplorerUrls: ["https://sepolia.basescan.org"],
};

export type WalletState = {
  available: boolean;
  address?: Address;
  chainId?: number;
  client?: WalletClient;
  connecting: boolean;
  error?: string;
  connect: () => Promise<void>;
  switchToBase: () => Promise<void>;
};

/** Minimal EIP-1193 (MetaMask or any injected wallet) connection. */
export function useWallet(): WalletState {
  const [available, setAvailable] = useState(false);
  const [address, setAddress] = useState<Address>();
  const [chainId, setChainId] = useState<number>();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const eth = window.ethereum;
    if (!eth) return;
    setAvailable(true);
    const onAccounts = (...a: unknown[]) => setAddress(((a[0] as string[]) ?? [])[0] as Address | undefined);
    const onChain = (...a: unknown[]) => setChainId(Number(a[0] as string));
    eth.on?.("accountsChanged", onAccounts);
    eth.on?.("chainChanged", onChain);
    // silent reconnect if already authorised
    eth.request({ method: "eth_accounts" }).then((a) => onAccounts(a)).catch(() => {});
    eth.request({ method: "eth_chainId" }).then((c) => onChain(c)).catch(() => {});
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, []);

  const connect = useCallback(async () => {
    const eth = window.ethereum;
    if (!eth) return setError("No injected wallet found. Install MetaMask or open this page in a wallet browser.");
    setConnecting(true);
    setError(undefined);
    try {
      const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      setAddress(accounts[0] as Address);
      setChainId(Number((await eth.request({ method: "eth_chainId" })) as string));
    } catch (e) {
      setError((e as { message?: string }).message ?? "Connection rejected");
    } finally {
      setConnecting(false);
    }
  }, []);

  const switchToBase = useCallback(async () => {
    const eth = window.ethereum;
    if (!eth) return;
    setError(undefined);
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: BASE_SEPOLIA_PARAMS.chainId }] });
    } catch (e) {
      const code = (e as { code?: number }).code;
      if (code === 4902 || code === -32603) {
        try {
          await eth.request({ method: "wallet_addEthereumChain", params: [BASE_SEPOLIA_PARAMS] });
        } catch (e2) {
          setError((e2 as { message?: string }).message ?? "Could not add Base Sepolia");
        }
      } else {
        setError((e as { message?: string }).message ?? "Network switch rejected");
      }
    }
  }, []);

  const client =
    available && address ? createWalletClient({ account: address, chain: baseSepolia, transport: custom(window.ethereum!) }) : undefined;

  return { available, address, chainId, client, connecting, error, connect, switchToBase };
}
