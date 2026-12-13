import React, { useState } from 'react';
import { useEscape } from '../hooks/useEscape';
import { useFocusReturn } from '../hooks/useFocusReturn';
import { ArrowLeft, Loader2, KeyRound, Unplug } from 'lucide-react';
import {
  loadNwcConnection, saveNwcConnection, clearNwcConnection, nwcDisplayLabel, queryNwcBalance,
} from '../services/nwcService';
import { NWC_RELAYS } from '../services/nwcUri';

interface NwcConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected: (sats: number) => void;
}

// Your own Lightning wallet, connected. Paste the connection string from your
// wallet app (Alby, Zeus and others call it Wallet Connect). The secret stays
// on this phone. Ye₿ente only relays your payments, encrypted.
export const NwcConnectModal: React.FC<NwcConnectModalProps> = ({ isOpen, onClose, onConnected }) => {
  useEscape(onClose, isOpen);
  useFocusReturn(isOpen);
  const existing = isOpen ? loadNwcConnection() : null;
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!isOpen) return null;

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      saveNwcConnection(value);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'That connection string does not parse.');
      setBusy(false);
      return;
    }
    setValue('');
    const balance = await queryNwcBalance();
    setBusy(false);
    if (!balance.available) {
      clearNwcConnection();
      setError(balance.error || 'Your wallet did not answer.');
      return;
    }
    onConnected(balance.sats || 0);
    onClose();
  };

  const disconnect = () => {
    clearNwcConnection();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60">
      <div role="dialog" aria-modal="true" aria-label="Connect your own wallet" className="bg-[var(--yb-surface-container-low)] border border-[var(--yb-outline-variant)] yb-sheet rounded-t-[28px] sm:rounded-[28px] w-full max-w-md overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--yb-outline-variant)]/60">
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-[var(--yb-on-surface-variant)] hover:text-[var(--yb-on-surface)]" aria-label="Back">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-lg font-bold tracking-tight">Your own wallet</h2>
          <span className="w-8" aria-hidden="true" />
        </div>
        <div className="p-5 overflow-y-auto">
          {existing ? (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-[var(--yb-on-surface-variant)]">
                Connected to <span className="font-semibold text-[var(--yb-on-surface)]">{nwcDisplayLabel()}</span>. Your sats stay
                in your wallet. This phone only sends your payments, encrypted.
              </p>
              <button
                type="button"
                onClick={disconnect}
                className="w-full h-12 rounded-full border border-[var(--yb-outline-variant)] text-[var(--yb-on-surface)] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[var(--yb-surface-container-high)]"
              >
                <Unplug className="w-4 h-4" /> Disconnect
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-[var(--yb-on-surface-variant)]">
                Paste the Wallet Connect string from your own Lightning wallet app. The secret stays on this phone.
                Ye₿ente never sees your keys.
              </p>
              <label className="block">
                <span className="block text-xs text-[var(--yb-on-surface-variant)] mb-1.5">Connection string</span>
                <textarea
                  rows={3}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder="nostr+walletconnect://…"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className="yb-sensitive w-full bg-[var(--yb-surface)] border border-[var(--yb-outline-variant)] rounded-2xl px-4 py-3 text-sm font-mono text-[var(--yb-on-surface)] focus:outline-none focus:border-[var(--yb-primary)] break-all"
                />
              </label>
              {error && <p className="text-xs text-red-400">{error}</p>}
              <button
                type="button"
                onClick={connect}
                disabled={busy || !value.trim()}
                className="w-full h-12 rounded-full bg-[var(--yb-primary-container)] hover:bg-[var(--yb-primary-container-hover)] text-[var(--yb-on-surface)] font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />} Connect
              </button>
              <p className="text-[11px] text-[var(--yb-on-surface-variant)]">
                Talks only to {NWC_RELAYS.join(', ')}.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
