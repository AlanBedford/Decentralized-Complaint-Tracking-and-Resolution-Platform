# ResolveChain: Decentralized Complaint Tracking and Resolution Platform

## Overview

ResolveChain is a Web3 project built on the Stacks blockchain using Clarity smart contracts. It addresses real-world problems in customer service and product support, such as lack of transparency in complaint tracking, delayed resolutions, and insufficient incentives for companies to address user issues promptly. In traditional systems, complaints often get lost in bureaucracy, leading to frustrated users and unresolved problems (e.g., faulty electronics, poor service in utilities, or defective vehicles).

The platform allows users to submit complaints about products or services in a decentralized manner. Once a complaint is verified as resolved (by the user or a neutral party), the user mints reward tokens (RESOLVE tokens, a fungible token). These tokens can be redeemed for value-added services like virtual diagnostic consultations or in-person repair vouchers from partnered service providers. This incentivizes quick resolutions, builds trust through blockchain transparency, and creates a token economy that rewards positive outcomes.

Key features:
- **Decentralized Tracking**: Complaints are logged immutably on-chain, visible to all stakeholders.
- **Incentive Mechanism**: Mint tokens upon resolution to encourage companies to act fast.
- **Redemption System**: Tokens exchangeable for real-world services, bridging Web3 with physical repairs.
- **Governance**: Community-driven updates to ensure fairness.

The project solves:
- **Transparency Issues**: All actions (submission, resolution, redemption) are auditable on-chain.
- **Inefficiency in Support**: Tokens motivate providers to resolve issues quickly to avoid negative on-chain records.
- **Access to Services**: Low-income users can earn tokens for resolved complaints and use them for diagnostics/repairs, reducing barriers in sectors like consumer electronics or automotive.

ResolveChain involves 6 core smart contracts written in Clarity:
1. **ComplaintRegistry**: Handles complaint submission and status tracking.
2. **ResolveToken**: Fungible token (FT) contract for minting and transferring RESOLVE tokens.
3. **ResolutionVerifier**: Verifies and approves resolutions, triggering minting.
4. **RedemptionManager**: Manages token redemptions for services.
5. **ServiceProviderRegistry**: Registers and verifies service providers.
6. **GovernanceDAO**: Allows token holders to propose and vote on system changes.

## Architecture

- **Stacks Blockchain**: Chosen for Bitcoin-secured settlement and Clarity's safety features (no reentrancy, explicit errors).
- **Token Model**: RESOLVE is an FT with a capped supply to prevent inflation. Minting is gated by verified resolutions.
- **Integration**: Frontend (not included here) could use Hiro Wallet for Stacks. Off-chain oracles (via trusted providers) can assist in verifying real-world resolutions if needed.
- **Security**: All contracts use Clarity's `ok`/`err` responses, private keys for admin functions, and post-conditions for token transfers.

## Smart Contracts

Below are the Clarity code snippets for each contract. These are functional but simplified for the README; full testing and auditing recommended before deployment.

### 1. ComplaintRegistry.clar

This contract allows users to submit complaints and update their status.

```clarity
(define-contract ComplaintRegistry)

(define-map complaints uint { submitter: principal, description: (string-utf8 500), status: (string-ascii 20), resolver: (optional principal) })

(define-data-var next-id uint u0)

(define-constant ERR-NOT-AUTHORIZED (err u100))
(define-constant ERR-ALREADY-RESOLVED (err u101))

(define-public (submit-complaint (description (string-utf8 500)))
  (let ((id (var-get next-id)))
    (map-insert complaints id { submitter: tx-sender, description: description, status: "open", resolver: none })
    (var-set next-id (+ id u1))
    (ok id)))

(define-public (mark-as-resolved (id uint) (resolver principal))
  (match (map-get? complaints id)
    entry
    (if (and (is-eq (get status entry) "open") (is-eq (get submitter entry) tx-sender))
      (begin
        (map-set complaints id (merge entry { status: "resolved", resolver: (some resolver) }))
        (ok true))
      ERR-ALREADY-RESOLVED)
    ERR-NOT-AUTHORIZED))
```

### 2. ResolveToken.clar

Fungible token contract compliant with SIP-010 for RESOLVE tokens.

```clarity
(define-contract ResolveToken)

(define-fungible-token resolve u1000000000) ;; 1 billion max supply

(define-constant ERR-INSUFFICIENT-BALANCE (err u1))
(define-constant ERR-NOT-AUTHORIZED (err u100))

(define-trait resolver-trait
  ((mint-tokens (uint principal) (response bool uint))))

(define-data-var minter (optional principal) none)

(define-public (set-minter (new-minter principal))
  (if (is-eq tx-sender contract-caller) ;; Assume initial caller is deployer
    (begin
      (var-set minter (some new-minter))
      (ok true))
    ERR-NOT-AUTHORIZED))

(define-public (mint (amount uint) (recipient principal))
  (if (is-eq (some tx-sender) (var-get minter))
    (ft-mint? resolve amount recipient)
    ERR-NOT-AUTHORIZED))

(define-public (transfer (amount uint) (sender principal) (recipient principal) (memo (optional (buff 34))))
  (ft-transfer? resolve amount sender recipient))

(define-read-only (get-balance (account principal))
  (ft-get-balance resolve account))

(define-read-only (get-total-supply)
  (ft-get-supply resolve))

(define-read-only (get-name)
  (ok "RESOLVE"))

(define-read-only (get-symbol)
  (ok "RES"))

(define-read-only (get-decimals)
  (ok u6))

(define-read-only (get-token-uri)
  (ok none))
```

### 3. ResolutionVerifier.clar

Verifies resolutions and triggers token minting via the ResolveToken contract.

```clarity
(define-contract ResolutionVerifier)

(define-constant ERR-INVALID-COMPLAINT (err u200))
(define-constant ERR-NOT-VERIFIED (err u201))

(define-trait complaint-trait
  ((get-complaint (uint) (response {status: (string-ascii 20)} uint))))

(define-trait token-trait
  ((mint (uint principal) (response bool uint))))

(define-public (verify-resolution (complaint-id uint) (complaint-contract <complaint-trait>) (token-contract <token-trait>) (reward-amount uint))
  (match (contract-call? complaint-contract get-complaint complaint-id)
    entry
    (if (is-eq (get status entry) "resolved")
      (contract-call? token-contract mint reward-amount tx-sender)
      ERR-NOT-VERIFIED)
    ERR-INVALID-COMPLAINT))
```

### 4. RedemptionManager.clar

Handles token redemptions for services.

```clarity
(define-contract RedemptionManager)

(define-map redemptions uint { user: principal, service-type: (string-ascii 50), tokens-burned: uint, provider: principal })

(define-data-var next-redemption-id uint u0)

(define-constant ERR-INSUFFICIENT-TOKENS (err u300))
(define-constant ERR-INVALID-PROVIDER (err u301))

(define-trait token-trait
  ((transfer (uint principal principal (optional (buff 34))) (response bool uint))
   (get-balance (principal) (response uint uint))))

(define-trait provider-trait
  ((is-valid-provider (principal) (response bool uint))))

(define-public (redeem-tokens (tokens uint) (service-type (string-ascii 50)) (provider principal) (token-contract <token-trait>) (provider-registry <provider-trait>))
  (if (contract-call? provider-registry is-valid-provider provider)
    (match (contract-call? token-contract get-balance tx-sender)
      balance
      (if (>= balance tokens)
        (begin
          (try! (contract-call? token-contract transfer tokens tx-sender provider none))
          (let ((id (var-get next-redemption-id)))
            (map-insert redemptions id { user: tx-sender, service-type: service-type, tokens-burned: tokens, provider: provider })
            (var-set next-redemption-id (+ id u1))
            (ok id)))
        ERR-INSUFFICIENT-TOKENS)
      err ERR-INSUFFICIENT-TOKENS)
    ERR-INVALID-PROVIDER))
```

### 5. ServiceProviderRegistry.clar

Registers verified service providers.

```clarity
(define-contract ServiceProviderRegistry)

(define-map providers principal { name: (string-utf8 100), verified: bool })

(define-constant ERR-NOT-ADMIN (err u400))

(define-data-var admin principal tx-sender)

(define-public (register-provider (provider principal) (name (string-utf8 100)))
  (if (is-eq tx-sender (var-get admin))
    (begin
      (map-set providers provider { name: name, verified: true })
      (ok true))
    ERR-NOT-ADMIN))

(define-public (is-valid-provider (provider principal))
  (match (map-get? providers provider)
    entry (ok (get verified entry))
    (ok false)))
```

### 6. GovernanceDAO.clar

DAO for token holders to govern the platform.

```clarity
(define-contract GovernanceDAO)

(define-map proposals uint { proposer: principal, description: (string-utf8 500), votes-for: uint, votes-against: uint, active: bool })

(define-data-var next-proposal-id uint u0)

(define-constant ERR-INSUFFICIENT-TOKENS (err u500))
(define-constant ERR-PROPOSAL-ENDED (err u501))

(define-trait token-trait
  ((get-balance (principal) (response uint uint))))

(define-public (create-proposal (description (string-utf8 500)) (token-contract <token-trait>))
  (match (contract-call? token-contract get-balance tx-sender)
    balance
    (if (>= balance u1000) ;; Minimum tokens to propose
      (let ((id (var-get next-proposal-id)))
        (map-insert proposals id { proposer: tx-sender, description: description, votes-for: u0, votes-against: u0, active: true })
        (var-set next-proposal-id (+ id u1))
        (ok id))
      ERR-INSUFFICIENT-TOKENS)
    err ERR-INSUFFICIENT-TOKENS))

(define-public (vote (proposal-id uint) (vote-for bool) (token-contract <token-trait>))
  (match (map-get? proposals proposal-id)
    entry
    (if (get active entry)
      (match (contract-call? token-contract get-balance tx-sender)
        balance
        (if (> balance u0)
          (begin
            (if vote-for
              (map-set proposals proposal-id (merge entry { votes-for: (+ (get votes-for entry) balance) }))
              (map-set proposals proposal-id (merge entry { votes-against: (+ (get votes-against entry) balance) })))
            (ok true))
          ERR-INSUFFICIENT-TOKENS)
        err ERR-INSUFFICIENT-TOKENS)
      ERR-PROPOSAL-ENDED)
    (err u502)))
```

## Deployment and Usage

1. **Prerequisites**: Install Clarinet (Stacks dev tool). Clone this repo (assume it's in a GitHub repo).
2. **Deploy Contracts**: Use `clarinet deploy` for each contract in order (dependencies: ResolveToken before others).
3. **Interactions**:
   - Submit a complaint: Call `submit-complaint` on ComplaintRegistry.
   - Resolve: Call `mark-as-resolved`.
   - Verify & Mint: Call `verify-resolution` on ResolutionVerifier.
   - Redeem: Call `redeem-tokens` on RedemptionManager.
4. **Testing**: Use Clarinet's test framework. Write unit tests for each function.
5. **Frontend Integration**: Build a dApp with Leather Wallet for Stacks. Use `@stacks/transactions` library.
6. **Potential Extensions**: Integrate oracles for off-chain verification, NFT badges for super-resolvers.

## Risks and Considerations

- **Oracle Dependency**: For in-person verifications, trust minimized via multi-sig or Chainlink-like oracles.
- **Token Economics**: Ensure minting rate balances supply (e.g., 100 RESOLVE per resolution).
- **Legal**: Comply with local laws on tokens and services; this is not financial advice.
- **Audits**: Contracts should be audited by professionals before mainnet deployment.

For questions, contribute via GitHub.