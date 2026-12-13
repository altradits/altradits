import { payInvoiceWithWebLN } from '../services/lightningService';
import { nwcConnected, payInvoiceWithNwc } from '../services/nwcService';
import { hasServerWallet, sendFromServerWallet, sendMobileDirect, directMobileStatus } from '../services/altraditsWallet';
import { biometricOn, approveWithBiometric } from '../services/biometric';
import { HoldNotice } from './HoldNotice';
import { useEscape } from '../hooks/useEscape';
import { useFocusReturn } from '../hooks/useFocusReturn';
import { useClipboardCopy } from '../hooks/useClipboardCopy';
import { SatsMotion, CountUp } from './SatsMotion';
import { celebrate } from '../services/celebrate';
import React, { useState, useEffect } from 'react';
import { UserWallet, ExchangeRates, Transaction, Currency } from '../types';
import {
  ArrowLeft,
  AlertTriangle,
  Copy,
  Check,
  ExternalLink,
  Fingerprint,
} from 'lucide-react';
import {
  Rail,
  RailQuote,
  refreshRails,
  isValidNumber,
  displayNumber,
  fullNumber,
  fetchQuote,
  requestInvoice,
  pollReceipt,
} from '../services/payoutRails';
import { isNetworkOnline } from '../services/offlineService';
import { PhoneInput } from './PhoneInput';
import { readableError } from '../services/errorText';
import { ManualRail, fetchManualRails } from '../services/manualRails';

interface SendMpesaModalProps {
  isOpen: boolean;
  onClose: () => void;
  wallet: UserWallet;
  rates: ExchangeRates;
  onSuccess: (tx: Omit<Transaction, 'id' | 'timestamp'>) => void;
}

// One input per screen, one-word buttons, four taps to paid:
// Where (no input) -> Number (phone) -> Amount (amount) -> Review (PIN at most).
// Help stands aside: pay-by-hand instructions when no automated rail can settle.
type Stage = 'where' | 'number' | 'amount' | 'review' | 'help';

export const SendMpesaModal: React.FC<SendMpesaModalProps> = ({
  isOpen,
  onClose,
  wallet,
  rates,
  onSuccess,
}) => {
  useEscape(onClose, isOpen);
  useFocusReturn(isOpen);
  const [amountMode, setAmountMode] = useState<'fiat' | 'sats'>('fiat');
  const [phone, setPhone] = useState<string>('');
  const [fiatAmountStr, setFiatAmountStr] = useState<string>('');
  const [satsAmountStr, setSatsAmountStr] = useState<string>('');
  const [step, setStep] = useState<'input' | 'processing' | 'success' | 'error'>('input');
  const [stage, setStage] = useState<Stage>('where');
  const [showDown, setShowDown] = useState(false);
  // Paid, but the partner hasn't confirmed delivery: never shown as delivered.
  const [pending, setPending] = useState(false);
  const [processingStatus, setProcessingStatus] = useState<string>('Initiating Lightning Transfer...');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [fatal, setFatal] = useState(false); // the money already moved: no blind retry, only Done
  const [realReference, setRealReference] = useState<string>('');
  const [merchantRecipientName, setMerchantRecipientName] = useState<string>('');
  const [receiptUrl, setReceiptUrl] = useState<string>('');
  const { copied: copiedRef, failed: copyRefFailed, copy: copyRef } = useClipboardCopy();
  const [pin, setPin] = useState<string>('');
  const server = hasServerWallet();
  const [usePin, setUsePin] = useState(false);
  // Fingerprint / face on this phone: no PIN typed on screen.
  const useBio = server && biometricOn() && !usePin;

  // The payout options the server has switched on (lib/rails.js): one button each.
  const [rails, setRails] = useState<Rail[]>([]);
  const [railId, setRailId] = useState('');
  const rail = rails.find((r) => r.id === railId) || rails[0];
  // The partner's live limits and rate for this number.
  const [quote, setQuote] = useState<RailQuote | null>(null);
  // Pay-by-hand instructions (cached for offline use).
  const [manualRails, setManualRails] = useState<ManualRail[]>([]);
  const [helpCountry, setHelpCountry] = useState('');
  const [helpNet, setHelpNet] = useState('');

  // Hooks run before the early return below, in the same order on every
  // render (React error #310).
  useEffect(() => {
    // A fresh journey on every open, with fresh health: the cached list may
    // predate an outage. The typed values stay, for a kinder retry.
    if (isOpen) {
      refreshRails().then(setRails);
      fetchManualRails().then(({ rails: m }) => setManualRails(m));
      setStep('input');
      setStage('where');
      setErrorMessage('');
      setFatal(false);
      setPending(false);
      setUsePin(false);
      setShowDown(false);
      setHelpCountry('');
      setHelpNet('');
    }
  }, [isOpen]);
  useEffect(() => {
    // One working rail needs no Where screen: start at the number.
    if (isOpen && rails.length === 1 && stage === 'where') setStage('number');
  }, [isOpen, rails.length, stage]);
  useEffect(() => {
    setQuote(null);
    if (isOpen && rail && isValidNumber(rail, phone) && isNetworkOnline()) {
      fetchQuote(rail, phone).then((q) => {
        if (q.success) setQuote(q);
      });
    }
  }, [isOpen, phone, rail?.id]);

  if (!isOpen) return null;
  if (!rail) {
    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60" onClick={onClose}>
        <div className="bg-[var(--yb-surface-container-low)] border border-[var(--yb-outline-variant)] yb-sheet rounded-t-[28px] sm:rounded-[28px] w-full max-w-md p-6 text-center text-sm text-[var(--yb-on-surface-variant)]">
          Loading the mobile-money options…
        </div>
      </div>
    );
  }

  // The app's live rate for this currency, if it has one; the partner's own rate wins when known.
  const currentRate = ({ KES: rates.btcKes, ETB: rates.btcEtb, USD: rates.btcUsd } as Record<string, number>)[rail.currency] || 0;
  const currencyCode = rail.currency;
  const currency = rail.currency as Currency;
  const amountValue = parseFloat(amountMode === 'fiat' ? fiatAmountStr : satsAmountStr) || 0;
  const availableSats = wallet.satsBalance ?? Math.round((wallet.btcBalance || 0) * 100_000_000);

  // The partner's rate: msat per unit of its currency (e.g. 9207 msat per KES)
  const partnerMultiplier = quote?.currency?.multiplier;

  let numericAmount = 0;
  let satsRequired = 0;

  if (amountMode === 'fiat') {
    numericAmount = amountValue;
    satsRequired = partnerMultiplier
      ? Math.ceil((numericAmount * partnerMultiplier) / 1000)
      : currentRate > 0
        ? Math.round((numericAmount / currentRate) * 100_000_000)
        : 0;
  } else {
    satsRequired = Math.round(amountValue);
    numericAmount = partnerMultiplier
      ? Math.floor((satsRequired * 1000) / partnerMultiplier)
      : currentRate > 0
        ? Math.round((satsRequired / 100_000_000) * currentRate)
        : 0;
  }

  // The partner's fee (Tando: 1%), as the server's list states it
  const satsFee = rail.feePercent > 0 ? Math.max(1, Math.ceil((satsRequired * rail.feePercent) / 100)) : 0;

  const feeFiat = currentRate > 0 ? Math.round((satsFee / 100_000_000) * currentRate * 100) / 100 : 0;
  const totalSatsDeducted = satsRequired + satsFee;
  const isInsufficientSats = totalSatsDeducted > availableSats;
  const currentlyOnline = isNetworkOnline();

  const getRecipientDisplay = () => displayNumber(rail, phone);

  const isPhoneValid = isValidNumber(rail, phone);
  // Inside the partner's limits when they are known; the server refuses the rest honestly.
  const withinLimits = !quote?.currency || (numericAmount >= quote.currency.minSendable && numericAmount <= quote.currency.maxSendable);
  const canPay = numericAmount > 0 && withinLimits && !isInsufficientSats && currentlyOnline;

  const handleConfirm = async () => {
    if (numericAmount <= 0) return;
    setFatal(false);

    if (!isPhoneValid) {
      setErrorMessage(`Enter a valid ${rail.name} number in ${rail.country}, like +${rail.dial} ${rail.example}.`);
      setStep('error');
      return;
    }

    if (isInsufficientSats) {
      setErrorMessage(
        `Insufficient Sats balance. Required: ${totalSatsDeducted.toLocaleString()} Sats, Available: ${availableSats.toLocaleString()} Sats.`
      );
      setStep('error');
      return;
    }

    if (!isNetworkOnline()) {
      setErrorMessage("You're offline. Connect to the internet to send.");
      setStep('error');
      return;
    }

    // Fingerprint / face first, before anything is shown as sending. A failed
    // check falls back to the PIN on this same screen, never to an error page.
    let passkey: unknown;
    if (useBio) {
      try {
        passkey = await approveWithBiometric();
      } catch (err: unknown) {
        setUsePin(true);
        setErrorMessage(readableError(err, 'Fingerprint not confirmed. Enter PIN.', true));
        return;
      }
    }

    setStep('processing');
    setErrorMessage('');
    setMerchantRecipientName('');
    setReceiptUrl('');

    // Direct M-Pesa: Ye₿ente pays the phone itself. The server takes the sats,
    // and gives them back if Safaricom refuses.
    if (rail.direct) {
      if (!server) {
        setErrorMessage('Paying M-Pesa directly needs your Ye₿ente wallet.');
        setStep('error');
        return;
      }
      try {
        setProcessingStatus('Paying M-Pesa...');
        let res = await sendMobileDirect(fullNumber(rail, phone), numericAmount, pin, passkey);
        setPin('');
        // Safaricom usually answers within seconds: wait up to 90 s for the M-Pesa code.
        // Three straight check failures stop the wait: the payment may have gone
        // through, so this error never offers a retry.
        const deadline = Date.now() + 90000;
        let statusFails = 0;
        while (res.status === 'pending' && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 3000));
          try {
            res = await directMobileStatus(res.id);
            statusFails = 0;
          } catch (err: unknown) {
            if (++statusFails >= 3) {
              const m = readableError(err, "Couldn't check this payment.", true);
              setErrorMessage(m.includes('History') ? m : `${m} Check History before trying again: it may have gone through.`);
              setFatal(true);
              setStep('error');
              return;
            }
          }
        }
        if (res.status === 'failed') {
          setErrorMessage(res.error || "M-Pesa didn't complete this payment. Your sats are back.");
          setStep('error');
          return;
        }
        const done = res.status === 'completed';
        const ref = res.receipt || res.id;
        setRealReference(ref);
        onSuccess({
          type: 'send_mpesa',
          title: `Send ${rail.name}`,
          status: done ? 'completed' : 'pending',
          fromCurrency: 'SATS',
          fromAmount: res.sats,
          toCurrency: currency,
          toAmount: res.kes,
          fee: 0,
          feeCurrency: 'SATS',
          realFeeSats: 0,
          realFeeFiat: 0,
          realFeeCurrency: currency,
          rateUsed: currentRate,
          recipient: getRecipientDisplay(),
          referenceNumber: ref,
          walletType: 'custodial',
          note: `${rail.name} paid directly by ${rail.partner}`,
        });
        if (done) celebrate({ kind: 'send', sats: res.sats, label: `${rail.name} ${getRecipientDisplay()}`, ref });
        setPending(!done);
        setStep('success');
      } catch (err: unknown) {
        setErrorMessage(readableError(err, 'Error processing transfer.', true));
        setStep('error');
      }
      return;
    }

    try {
      setProcessingStatus(`Asking ${rail.partner} for an invoice...`);

      // Step 1: an invoice priced in the local currency, from the partner
      const invoiceRes = await requestInvoice(rail, {
        phone,
        amount: numericAmount,
        callbackUrl: quote?.callback,
      });

      if (!invoiceRes.success || !invoiceRes.pr) {
        setErrorMessage(invoiceRes.error || `${rail.partner} could not make an invoice.`);
        setStep('error');
        return;
      }

      const paymentHash = invoiceRes.paymentHash;
      const receipt = invoiceRes.receiptUrl || '';
      setReceiptUrl(receipt);

      // Step 2: Settle payment off-chain: from the Altradits wallet (with the PIN),
      // or from the user's own wallet (WebLN). The server refuses any invoice
      // above the quote, so a dishonest partner can never overcharge.
      const maxSats = totalSatsDeducted + Math.max(10, Math.ceil(totalSatsDeducted * 0.01));
      let paid: { paid: boolean; error?: string };
      let paymentPending = false;
      if (server) {
        try {
          const sent = await sendFromServerWallet(invoiceRes.pr, 0, pin, passkey, maxSats);
          setPin('');
          if (sent.status === 'pending') paymentPending = true;
          paid = { paid: true };
        } catch (err: unknown) {
          setErrorMessage(readableError(err, 'Lightning payment route unavailable.', true));
          setStep('error');
          return;
        }
      } else if (nwcConnected()) {
        paid = await payInvoiceWithNwc(invoiceRes.pr);
      } else {
        paid = await payInvoiceWithWebLN(invoiceRes.pr);
      }
      if (!paid.paid) {
        setErrorMessage(paid.error || 'No Lightning wallet was found in this browser to pay with.');
        setStep('error');
        return;
      }
      setProcessingStatus(`Delivering to ${rail.name}...`);

      // Step 3: wait for the partner's confirmation (e.g. the M-Pesa code)
      if (paymentHash && rail.receipt && !paymentPending) {
        const pollRes = await pollReceipt(rail, paymentHash, {
          timeoutMs: 90000,
          intervalMs: 3000,
          onUpdate: (tx) => {
            if (tx.merchantName) setMerchantRecipientName(tx.merchantName);
          },
        });

        if (pollRes.success && pollRes.payment) {
          const tx = pollRes.payment;
          const refCode = tx.paymentNetworkReceipt || paymentHash.slice(0, 10).toUpperCase();
          setRealReference(refCode);
          if (tx.merchantName) setMerchantRecipientName(tx.merchantName);

          onSuccess({
            type: 'send_mpesa',
            title: `Send ${rail.name}`,
            status: 'completed',
            fromCurrency: 'SATS',
            fromAmount: satsRequired,
            toCurrency: currency,
            toAmount: tx.currencyAmountSent || numericAmount,
            fee: satsFee,
            feeCurrency: 'SATS',
            realFeeSats: satsFee,
            realFeeFiat: feeFiat,
            realFeeCurrency: currency,
            rateUsed: currentRate,
            recipient: tx.merchantName ? `${tx.merchantName} (${getRecipientDisplay()})` : getRecipientDisplay(),
            referenceNumber: refCode,
            receiptUrl: receipt,
            paymentHash,
            walletType: 'custodial',
            note: `${rail.name} delivery through ${rail.partner}`,
          });

          celebrate({ kind: 'send', sats: totalSatsDeducted, label: `${rail.name} ${getRecipientDisplay()}`, ref: paymentHash });
          setPending(false);
          setStep('success');
          return;
        }
        // The partner refused or lost it: the sats already left, so this error
        // never offers a retry. Only a wait still pending shows as pending.
        if (pollRes.terminal) {
          const ref = paymentHash.slice(0, 10).toUpperCase();
          setRealReference(ref);
          setErrorMessage(`${pollRes.error || `${rail.partner} could not pay out.`} Your sats left the wallet. Note ${ref} and check History: if they don't return, contact us from the Contact page.`);
          setFatal(true);
          setStep('error');
          return;
        }
      }

      // No confirmation yet: the payout is still on its way on the partner's side
      const fallbackRef = paymentHash ? paymentHash.slice(0, 10).toUpperCase() : `LN-${Date.now().toString(36).toUpperCase()}`;
      setRealReference(fallbackRef);

      onSuccess({
        type: 'send_mpesa',
        title: `Send ${rail.name}`,
        status: 'pending',
        fromCurrency: 'SATS',
        fromAmount: satsRequired,
        toCurrency: currency,
        toAmount: numericAmount,
        fee: satsFee,
        feeCurrency: 'SATS',
        realFeeSats: satsFee,
        realFeeFiat: feeFiat,
        realFeeCurrency: currency,
        rateUsed: currentRate,
        recipient: getRecipientDisplay(),
        referenceNumber: fallbackRef,
        receiptUrl: receipt,
        paymentHash,
        walletType: 'custodial',
        note: `${rail.name} payment through ${rail.partner}`,
      });

      // No confirmation: on its way, not delivered. No celebration.
      setPending(true);
      setStep('success');
    } catch (err: unknown) {
      setErrorMessage(readableError(err, 'Error processing transfer.', true));
      setStep('error');
    }
  };

  const handleResetAndClose = () => {
    setStep('input');
    setStage('where');
    setErrorMessage('');
    setFatal(false);
    setUsePin(false);
    setPin('');
    setHelpCountry('');
    setHelpNet('');
    onClose();
  };

  const handleBack = () => {
    if (step === 'error') {
      if (fatal) {
        handleResetAndClose();
        return;
      }
      setStep('input');
      setStage('review');
      setErrorMessage('');
      return;
    }
    if (step !== 'input') {
      handleResetAndClose();
      return;
    }
    if (stage === 'help') {
      if (helpNet) setHelpNet('');
      else if (helpCountry) setHelpCountry('');
      else setStage('where');
      return;
    }
    if (stage === 'review') setStage('amount');
    else if (stage === 'amount') setStage('number');
    else if (stage === 'number') {
      if (rails.length > 1) setStage('where');
      else handleResetAndClose();
    }
    else handleResetAndClose();
  };

  const handleCopyRef = () => {
    if (!realReference) return;
    void copyRef(realReference);
  };

  const headerTitle = stage === 'help' ? 'Help' : `Send ${rail.name}`;
  const upRails = rails.filter((r) => !r.down);
  const downRails = rails.filter((r) => r.down);
  const whereRails = upRails.length > 0 ? upRails : rails;
  const stageIndex = { where: 0, number: 1, amount: 2, review: 3, help: -1 }[stage];
  const helpCountries = [...new Set(manualRails.map((m) => m.country))];
  const helpNets = manualRails.filter((m) => m.country === helpCountry);
  const helpCard = helpNets.find((m) => m.network === helpNet);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60">
      <div role="dialog" aria-modal="true" aria-label="M-Pesa" className="bg-[var(--yb-surface-container-low)] border border-[var(--yb-outline-variant)] yb-sheet rounded-t-[28px] sm:rounded-[28px] w-full max-w-md overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header with Textless Back Navigation */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--yb-outline-variant)]/60">
          <button
            type="button"
            onClick={handleBack}
            className="p-1.5 rounded-lg text-[var(--yb-on-surface-variant)] hover:text-[var(--yb-on-surface)]"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-base font-bold text-[var(--yb-on-surface)]">{headerTitle}</h2>
          <div className="w-8" aria-hidden="true" />
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4">
          {step === 'input' && (
            <>
              {/* Progress dots: where the traveler stands in four taps (hidden on Help) */}
              {stage !== 'help' && (
                <div className="flex justify-center gap-2" aria-hidden="true">
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={`h-1.5 w-8 rounded-full ${i <= stageIndex ? 'bg-[var(--yb-primary)]' : 'bg-[var(--yb-surface-container-high)]'}`}
                    />
                  ))}
                </div>
              )}

              {stage === 'where' && (
                <div className="space-y-2">
                  {whereRails.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => { setRailId(r.id); setPhone(''); setQuote(null); setStage('number'); }}
                      className="w-full min-h-14 p-4 rounded-2xl border text-left bg-[var(--yb-surface)] border-[var(--yb-outline-variant)] hover:border-[var(--yb-primary)]"
                    >
                      <span className="block text-base font-bold text-[var(--yb-on-surface)]">{r.name}</span>
                      <span className="block text-xs text-[var(--yb-on-surface-variant)]">
                        {r.country}{r.down ? ' · Paused' : ''}
                      </span>
                    </button>
                  ))}
                  {upRails.length > 0 && downRails.length > 0 && !showDown && (
                    <button
                      type="button"
                      onClick={() => setShowDown(true)}
                      className="w-full h-11 rounded-2xl text-xs font-semibold text-[var(--yb-on-surface-variant)] hover:text-[var(--yb-on-surface)]"
                    >
                      More
                    </button>
                  )}
                  {showDown && downRails.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => { setRailId(r.id); setPhone(''); setQuote(null); setStage('number'); }}
                      className="w-full min-h-14 p-4 rounded-2xl border text-left bg-[var(--yb-surface)] border-[var(--yb-outline-variant)] opacity-70"
                    >
                      <span className="block text-base font-bold text-[var(--yb-on-surface)]">{r.name}</span>
                      <span className="block text-xs text-[var(--yb-on-surface-variant)]">{r.country} · Paused</span>
                    </button>
                  ))}
                  {!currentlyOnline && (
                    <p role="status" className="px-1 text-xs text-amber-300">
                      Offline. Help below works without data.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => { setHelpCountry(''); setHelpNet(''); setStage('help'); }}
                    className="w-full h-11 rounded-2xl text-xs font-semibold text-[var(--yb-primary)] hover:underline"
                  >
                    Help
                  </button>
                </div>
              )}

              {stage === 'help' && !helpCountry && (
                <div className="space-y-2">
                  {helpCountries.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setHelpCountry(c)}
                      className="w-full min-h-14 p-4 rounded-2xl border text-left bg-[var(--yb-surface)] border-[var(--yb-outline-variant)] hover:border-[var(--yb-primary)]"
                    >
                      <span className="block text-base font-bold text-[var(--yb-on-surface)]">{c}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleBack}
                    className="w-full h-14 rounded-full bg-[var(--yb-surface-container)] hover:bg-[var(--yb-surface-container-high)] text-[var(--yb-on-surface)] font-bold text-sm"
                  >
                    Back
                  </button>
                </div>
              )}

              {stage === 'help' && helpCountry && !helpCard && (
                <div className="space-y-2">
                  {helpNets.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setHelpNet(m.network)}
                      className="w-full min-h-14 p-4 rounded-2xl border text-left bg-[var(--yb-surface)] border-[var(--yb-outline-variant)] hover:border-[var(--yb-primary)]"
                    >
                      <span className="block text-base font-bold text-[var(--yb-on-surface)]">{m.network}</span>
                      <span className="block text-xs text-[var(--yb-on-surface-variant)]">{m.currency}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleBack}
                    className="w-full h-14 rounded-full bg-[var(--yb-surface-container)] hover:bg-[var(--yb-surface-container-high)] text-[var(--yb-on-surface)] font-bold text-sm"
                  >
                    Back
                  </button>
                </div>
              )}

              {stage === 'help' && helpCard && (
                <div className="space-y-3">
                  <div className="bg-[var(--yb-surface)] border border-[var(--yb-outline-variant)] rounded-2xl p-4 space-y-2 text-sm">
                    <p className="font-bold text-[var(--yb-on-surface)]">
                      {helpCard.network} · {helpCard.country}
                    </p>
                    <p className="font-mono text-[var(--yb-secondary)]">{helpCard.example}</p>
                    {helpCard.payer.map((s, i) => (
                      <p key={i} className="text-[var(--yb-on-surface-variant)]">{s}</p>
                    ))}
                    {helpCard.payee.map((s, i) => (
                      <p key={i} className="text-xs text-amber-300">{s}</p>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleBack}
                      className="h-14 px-6 rounded-full bg-[var(--yb-surface-container)] hover:bg-[var(--yb-surface-container-high)] text-[var(--yb-on-surface)] font-bold text-sm"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={() => { setHelpCountry(''); setHelpNet(''); setStage('where'); }}
                      className="flex-1 h-14 rounded-full bg-[var(--yb-primary-container)] hover:bg-[var(--yb-primary-container-hover)] text-[var(--yb-on-surface)] font-bold text-sm"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}

              {stage === 'number' && (
                <>
                  <PhoneInput
                    key={rail.id}
                    dial={rail.dial}
                    digits={rail.digits}
                    example={rail.example}
                    value={phone}
                    onChange={(full) => setPhone(full)}
                    label={`${rail.name} number`}
                    ariaLabel={`${rail.name} number`}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleBack}
                      className="h-14 px-6 rounded-full bg-[var(--yb-surface-container)] hover:bg-[var(--yb-surface-container-high)] text-[var(--yb-on-surface)] font-bold text-sm"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={() => setStage('amount')}
                      disabled={!isPhoneValid}
                      className="flex-1 h-14 rounded-full bg-[var(--yb-primary-container)] hover:bg-[var(--yb-primary-container-hover)] text-[var(--yb-on-surface)] font-bold text-sm disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setHelpCountry(''); setHelpNet(''); setStage('help'); }}
                    className="w-full h-11 rounded-2xl text-xs font-semibold text-[var(--yb-primary)] hover:underline"
                  >
                    Help
                  </button>
                </>
              )}

              {stage === 'amount' && (
                <>
                  <div className="flex justify-between items-center px-1 text-xs">
                    <span className="text-[var(--yb-on-surface-variant)]">Available</span>
                    <span className="font-mono font-semibold text-[var(--yb-secondary)]">
                      {availableSats.toLocaleString()} Sats (~{Math.round((availableSats / 100_000_000) * currentRate).toLocaleString()} {currencyCode})
                    </span>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--yb-secondary)] mb-1.5">
                      {amountMode === 'fiat' ? `${rail.name} amount` : 'Sats to send'}
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        value={amountMode === 'fiat' ? fiatAmountStr : satsAmountStr}
                        onChange={(e) => {
                          if (amountMode === 'fiat') {
                            setFiatAmountStr(e.target.value);
                          } else {
                            setSatsAmountStr(e.target.value);
                          }
                        }}
                        onWheel={(e) => e.currentTarget.blur()}
                        placeholder="0"
                        min="1"
                        className="w-full bg-[var(--yb-surface)] border border-[var(--yb-outline-variant)] rounded-2xl px-4 py-3 text-lg font-mono font-bold text-[var(--yb-on-surface)] focus:outline-none focus:border-[var(--yb-primary)]"
                      />
                      <span className="absolute right-4 top-3.5 font-mono text-sm font-semibold text-[var(--yb-secondary)]">
                        {amountMode === 'fiat' ? currencyCode : 'Sats'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAmountMode(amountMode === 'fiat' ? 'sats' : 'fiat')}
                      className="mt-1.5 text-[11px] font-semibold text-[var(--yb-primary)] hover:underline"
                    >
                      {amountMode === 'fiat' ? 'Sats' : currencyCode}
                    </button>
                  </div>
                  {quote?.currency && (
                    <div className="flex justify-between items-center px-1 text-[11px] font-mono text-[var(--yb-on-surface-variant)]">
                      <span>{rail.partner} limits</span>
                      <span className="text-[var(--yb-secondary)]">
                        {quote.currency.minSendable} - {quote.currency.maxSendable.toLocaleString()} {currencyCode}
                      </span>
                    </div>
                  )}
                  {amountValue > 0 && !withinLimits && quote?.currency && (
                    <p role="status" className="px-1 text-xs text-amber-300">
                      Between {quote.currency.minSendable} and {quote.currency.maxSendable.toLocaleString()} {currencyCode}.
                    </p>
                  )}
                  {isInsufficientSats && totalSatsDeducted > 0 && (
                    <p role="status" className="px-1 text-xs text-amber-300">
                      Too much: {totalSatsDeducted.toLocaleString()} Sats needed, {availableSats.toLocaleString()} held.
                    </p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleBack}
                      className="h-14 px-6 rounded-full bg-[var(--yb-surface-container)] hover:bg-[var(--yb-surface-container-high)] text-[var(--yb-on-surface)] font-bold text-sm"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={() => { setErrorMessage(''); setStage('review'); }}
                      disabled={amountValue <= 0 || !withinLimits || isInsufficientSats}
                      className="flex-1 h-14 rounded-full bg-[var(--yb-primary-container)] hover:bg-[var(--yb-primary-container-hover)] text-[var(--yb-on-surface)] font-bold text-sm disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </>
              )}

              {stage === 'review' && (
                <>
                  <div className="space-y-1.5 px-1 font-mono text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-[var(--yb-on-surface-variant)]">To</span>
                      <span className="font-bold text-[var(--yb-on-surface)]">{getRecipientDisplay()}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-[var(--yb-on-surface-variant)]">Amount</span>
                      <span className="font-bold text-[var(--yb-on-surface)]">
                        {numericAmount.toLocaleString()} {currencyCode}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-[var(--yb-on-surface-variant)]">
                      <span>Fee ({rail.feePercent}%)</span>
                      <span>{satsFee} Sats (~{feeFiat} {currencyCode})</span>
                    </div>
                    <div className="flex justify-between items-center text-[var(--yb-on-surface-variant)]">
                      <span>Receives</span>
                      <span>{numericAmount.toLocaleString()} {currencyCode}</span>
                    </div>
                  </div>
                  {server && wallet.hold && <HoldNotice hold={wallet.hold} />}
                  {server && (!biometricOn() || usePin) && (
                    <div>
                      <div className="text-xs text-[var(--yb-secondary)] mb-1.5 font-semibold">PIN</div>
                      <input
                        type="password"
                        inputMode="numeric"
                        autoComplete="new-password"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        maxLength={6}
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="yb-sensitive w-full bg-[var(--yb-surface)] border border-[var(--yb-outline-variant)] rounded-2xl px-4 py-3 text-lg font-mono tracking-[0.5em] text-[var(--yb-on-surface)] focus:outline-none"
                      />
                      <p className="text-[11px] text-[var(--yb-on-surface-variant)] mt-1.5">PIN needed for every payment.</p>
                    </div>
                  )}
                  {errorMessage && (
                    <p role="status" className="px-1 text-xs text-amber-300">{errorMessage}</p>
                  )}
                  {!currentlyOnline && (
                    <p role="status" className="px-1 text-xs text-amber-300">Offline. Connect, then pay.</p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleBack}
                      className="h-14 px-6 rounded-full bg-[var(--yb-surface-container)] hover:bg-[var(--yb-surface-container-high)] text-[var(--yb-on-surface)] font-bold text-sm"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirm}
                      disabled={
                        !currentlyOnline ||
                        isInsufficientSats ||
                        (server && !useBio && !/^\d{6}$/.test(pin))
                      }
                      className="flex-1 h-14 rounded-full bg-[var(--yb-primary-container)] hover:bg-[var(--yb-primary-container-hover)] text-[var(--yb-on-surface)] font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {useBio && <Fingerprint className="w-4 h-4" />}
                      Pay
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {step === 'processing' && (
            <div className="py-8 flex flex-col items-center text-center space-y-4">
              <SatsMotion mode="sending" />
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-[var(--yb-on-surface)]">
                  Sending {rail.name} through {rail.partner}
                </h3>
                <p className="text-xs text-[var(--yb-on-surface-variant)] font-mono">{processingStatus}</p>
              </div>
            </div>
          )}

          {step === 'error' && (
            <div className="py-6 flex flex-col items-center text-center space-y-4">
              <div className="w-14 h-14 rounded-full bg-red-950/30 border border-red-500/40 flex items-center justify-center text-red-400">
                <AlertTriangle className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[var(--yb-on-surface)]">Transfer Failed</h3>
                <p className="text-xs text-red-300 mt-1 max-w-xs">{errorMessage}</p>
              </div>

              <div className="flex gap-2 w-full">
                <button
                  type="button"
                  onClick={() => (fatal ? handleResetAndClose() : setStep('input'))}
                  className="flex-1 h-11 rounded-2xl bg-[var(--yb-surface-container)] hover:bg-[var(--yb-surface-container-high)] text-[var(--yb-on-surface)] font-medium text-xs"
                >
                  {fatal ? 'Done' : 'Retry'}
                </button>
              </div>
            </div>
          )}

          {step === 'success' && (
            <div className="py-6 flex flex-col items-center text-center space-y-4">
              {pending ? <SatsMotion mode="sending" /> : <SatsMotion mode="sent" />}
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-[var(--yb-on-surface)]">
                  {pending ? `${rail.name} not confirmed yet` : `${rail.name} delivered`}
                </h3>
                {pending && (
                  <p className="text-xs text-[var(--yb-on-surface-variant)]">
                    {rail.partner} hasn't confirmed delivery yet. Check History in a few minutes.
                  </p>
                )}
              </div>

              <div className="w-full bg-[var(--yb-surface)] border border-[var(--yb-outline-variant)] rounded-2xl p-3.5 text-left font-mono text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-[var(--yb-on-surface-variant)]">{pending ? 'Amount' : 'Delivered'}</span>
                  <span className={`${pending ? 'text-[var(--yb-secondary)]' : 'text-emerald-400'} font-bold`}><CountUp value={numericAmount} /> {currencyCode}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--yb-on-surface-variant)]">Recipient</span>
                  <span className="text-[var(--yb-secondary)]">
                    {merchantRecipientName ? `${merchantRecipientName} (${getRecipientDisplay()})` : getRecipientDisplay()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--yb-on-surface-variant)]">Sats Deducted</span>
                  <span className="text-[var(--yb-secondary)] font-bold">{totalSatsDeducted.toLocaleString()} Sats</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--yb-on-surface-variant)]">{rail.partner} fee ({rail.feePercent}%)</span>
                  <span className="text-[var(--yb-secondary)]">{satsFee} Sats (~{feeFiat} {currencyCode})</span>
                </div>
                {realReference && (
                  <div className="flex justify-between items-center">
                    <span className="text-[var(--yb-on-surface-variant)]">{rail.name} code</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-emerald-300 font-bold text-xs truncate max-w-[150px]">{realReference}</span>
                      <button
                        type="button"
                        onClick={handleCopyRef}
                        className="p-1 text-[var(--yb-on-surface-variant)] hover:text-[var(--yb-on-surface)]"
                        aria-label="Copy code"
                        title="Copy code"
                      >
                        {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                      {copyRefFailed && <span role="status" className="text-[11px] text-red-300">Copy failed</span>}
                    </div>
                  </div>
                )}
                {receiptUrl && (
                  <div className="flex justify-between items-center pt-1 border-t border-[var(--yb-outline-variant)]/60">
                    <span className="text-[var(--yb-on-surface-variant)]">Receipt</span>
                    <a
                      href={receiptUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--yb-secondary)] hover:text-[var(--yb-on-surface)] underline flex items-center gap-1"
                    >
                      <span>{rail.host}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleResetAndClose}
                className="w-full h-11 rounded-2xl bg-[var(--yb-surface-container)] hover:bg-[var(--yb-surface-container-high)] text-[var(--yb-on-surface)] font-medium text-sm"
              >
                Done
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
