# Self-custody wallet quickstart

Create a Ye₿ente self-custody wallet on your own machine. Your keys stay
with you. The page never sees your 24 words or your wallet password.

You need a computer that stays on while you use the wallet, the
Wavelength daemon binaries, and this repository.

## 1. Get the daemon

Download `waved` and `wavecli` for your system from the Wavelength
releases page: https://github.com/lightninglabs/wavelength/releases

Verify the archive checksum against the release manifest before running
anything. Daemon and CLI docs: https://wavelength.lightning.engineering

## 2. Pick a network

Signet is the practice network. Its coins are test coins with no value.
Create there first and learn with nothing at stake.

Mainnet is real money. Create on mainnet only after the signet run feels
boring.

## 3. Start the daemon

Signet:

```sh
waved --network=signet --wallet.type=lwwallet
```

Mainnet:

```sh
waved --network=mainnet --allow-mainnet --wallet.type=lwwallet
```

Keep the daemon running in its own terminal.

## 4. Create and unlock

Choose a wallet password. On mainnet it guards real sats: long and
unique, kept in a file only you can read (mode 0600). Never put it in
git, issues, or chat.

Signet:

```sh
WAVED_WALLET_PASSWORD=your_password wavecli --network=signet create
```

Mainnet:

```sh
WAVED_WALLET_PASSWORD=your_password wavecli --network=mainnet create
```

Unlock after every daemon restart, with `unlock` instead of `create`
and the same network flag.

Creation can take over a minute. If the command times out, the wallet
may already exist. Check state with `getinfo` or `activity` before
creating again. Creating twice does not make a second wallet.

## Back up before you fund

1. At `create`, the daemon prints 24 words once. Write them on paper,
   in order.
2. Check the words back against the screen.
3. Store the paper offline, away from the machine.
4. Confirm the wallet shows ready on the right network:
   `wavecli --network=<network> getinfo`.
5. Fund a small test amount first. Confirm it arrives.
6. Only then move larger amounts.

Never type the words into a web page, chat, git, or a cloud note. No one
from Ye₿ente will ever ask for them. If a page asks, close it.

Practice restoring from paper words on signet before mainnet holds
anything you cannot afford to lose.

## 5. Start the bridge and open the wallet

Clone this repository and start its server with the bridge on:

```sh
git clone https://github.com/altradits/altradits.git
cd altradits
YEBENTE_BRIDGE=1 WAVE_CLI=/path/to/wavecli PORT=8766 BRIDGE_W1_PASSWORD_FILE=/path/to/wallet-password-file npm start
```

A mainnet bridge also needs `YEBENTE_BRIDGE_MAINNET=1` and
`BRIDGE_NETWORK=mainnet` in the environment.

Open http://localhost:8766/self-custody. The page talks only to the
bridge on your machine. The hosted page at altradits.com/self-custody
can pair to this bridge through the relay, or open the local page and
tap "Open hosted wallet, paired automatically".

Bridge rules:

- Localhost only, and off unless `YEBENTE_BRIDGE=1`.
- Passwords never enter the browser. Page unlock reads the password
  file you named, server side.
- The server holds no keys and no funds.
- Never run this server with the bridge on a public host.

## 6. Fund small, then grow

1. Open Receive and copy the on-chain address. Any wallet can pay it.
2. Send a small test amount on-chain. Confirm the balance shows on the page.
3. Move larger amounts only after the steps above feel routine.

Lightning invoice receiving is not offered. The swap route hint carries a
channel id that matches no public channel, so wallet apps outside Your Keys
cannot pay those invoices (Wallet of Satoshi failed on 21 Dec 2026). Receive
on-chain from any wallet instead.

Leaving the wallet to on-chain (an exit) costs network fees that change
with congestion. For large amounts, check the exit cost at the current
fee rate before depositing.

## Email backup

The browser wallet can save an encrypted copy of your recovery words under your email address and a backup password you choose.
Confirm the email address first. The password is only used on this device to encrypt the copy.
To recover on a new device, use the email backup with your email address and your backup password. You get your words back, then restore the wallet with them.
Lose both your words and this password and recovery is impossible.

## If something looks wrong

- Page says connect the wallet first: the bridge is not running, or you
  opened the hosted page without pairing. Start the bridge above, or
  pair through the relay.
- Wallet unreachable: the daemon is down, or the page is looking at a
  wallet id your bridge does not serve.
- Wallet locked: tap Unlock on the Wallet screen. The bridge reads the
  password from the file you named, never from the page.
- Wrong network badge: you created on the other network. Signet coins
  cannot spend on mainnet, and mainnet sats cannot appear on signet.
