(define-fungible-token resolve u1000000000)

(define-constant TOKEN-NAME "Resolve Token")
(define-constant TOKEN-SYMBOL "RESOLVE")
(define-constant TOKEN-DECIMALS u6)
(define-constant TOKEN-URI (some u"https://resolvechain.xyz/token-metadata.json"))

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-MINTER-LOCKED u101)
(define-constant ERR-INVALID-AMOUNT u102)
(define-constant ERR-INSUFFICIENT-BALANCE u103)
(define-constant ERR-BURN-EXCEEDS-BALANCE u104)
(define-constant ERR-CONTRACT-PAUSED u105)
(define-constant ERR-ALLOWANCE-EXCEEDED u106)
(define-constant ERR-ZERO-ADDRESS u107)

(define-data-var contract-owner principal tx-sender)
(define-data-var token-minter (optional principal) (some tx-sender))
(define-data-var minter-locked bool false)
(define-data-var contract-paused bool false)

(define-data-var total-minted uint u0)
(define-data-var total-burned uint u0)

(define-map allowances
  { owner: principal, spender: principal }
  { allowance: uint }
)

(define-read-only (get-name) (ok TOKEN-NAME))
(define-read-only (get-symbol) (ok TOKEN-SYMBOL))
(define-read-only (get-decimals) (ok TOKEN-DECIMALS))
(define-read-only (get-total-supply) (ok (ft-get-supply resolve)))
(define-read-only (get-token-uri) (ok TOKEN-URI))

(define-read-only (get-balance (account principal))
  (ok (ft-get-balance resolve account))
)

(define-read-only (get-allowance (owner principal) (spender principal))
  (ok (default-to u0
    (get allowance (map-get? allowances { owner: owner, spender: spender }))))
)

(define-read-only (is-minter (who principal))
  (ok (is-eq (var-get token-minter) (some who)))
)

(define-read-only (is-paused) (ok (var-get contract-paused)))

(define-private (is-owner)
  (is-eq tx-sender (var-get contract-owner))
)

(define-private (is-current-minter)
  (is-eq (var-get token-minter) (some tx-sender))
)

(define-private (assert-not-paused)
  (asserts! (not (var-get contract-paused)) (err ERR-CONTRACT-PAUSED))
)

(define-private (assert-valid-amount (amount uint))
  (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
)

(define-private (assert-not-zero-address (addr principal))
  (asserts! (not (is-eq addr tx-sender)) (err ERR-ZERO-ADDRESS))
)

(define-public (transfer (amount uint) (sender principal) (recipient principal) (memo (optional (buff 34))))
  (let ((from (if (is-eq tx-sender sender) sender tx-sender)))
    (try! (assert-not-paused))
    (try! (assert-valid-amount amount))
    (assert-not-zero-address sender)
    (assert-not-zero-address recipient)
    (if (is-eq tx-sender sender)
        (ft-transfer? resolve amount sender recipient)
        (let ((current-allowance (default-to u0
                 (get allowance (map-get? allowances { owner: sender, spender: tx-sender })))))
          (asserts! (>= current-allowance amount) (err ERR-ALLOWANCE-EXCEEDED))
          (map-set allowances
            { owner: sender, spender: tx-sender }
            { allowance: (- current-allowance amount) })
          (ft-transfer? resolve amount sender recipient)))))

(define-public (approve (spender principal) (amount uint))
  (begin
    (try! (assert-not-paused))
    (try! (assert-valid-amount amount))
    (assert-not-zero-address spender)
    (map-set allowances
      { owner: tx-sender, spender: spender }
      { allowance: amount })
    (ok true)))

(define-public (increase-allowance (spender principal) (increase-by uint))
  (begin
    (try! (assert-not-paused))
    (try! (assert-valid-amount increase-by))
    (assert-not-zero-address spender)
    (let ((current (default-to u0 (get allowance (map-get? allowances { owner: tx-sender, spender: spender })))))
      (map-set allowances
        { owner: tx-sender, spender: spender }
        { allowance: (+ current increase-by) })
      (ok true))))

(define-public (decrease-allowance (spender principal) (decrease-by uint))
  (begin
    (try! (assert-not-paused))
    (try! (assert-valid-amount decrease-by))
    (assert-not-zero-address spender)
    (let ((current (default-to u0 (get allowance (map-get? allowances { owner: tx-sender, spender: spender })))))
      (asserts! (>= current decrease-by) (err ERR-INSUFFICIENT-BALANCE))
      (map-set allowances
        { owner: tx-sender, spender: spender }
        { allowance: (- current decrease-by) })
      (ok true))))

(define-public (mint (amount uint) (recipient principal))
  (begin
    (asserts! (is-current-minter) (err ERR-NOT-AUTHORIZED))
    (try! (assert-not-paused))
    (try! (assert-valid-amount amount))
    (assert-not-zero-address recipient)
    (var-set total-minted (+ (var-get total-minted) amount))
    (ft-mint? resolve amount recipient)))

(define-public (burn (amount uint) (owner principal))
  (begin
    (asserts! (or (is-eq tx-sender owner) (is-current-minter)) (err ERR-NOT-AUTHORIZED))
    (try! (assert-not-paused))
    (try! (assert-valid-amount amount))
    (asserts! (>= (ft-get-balance resolve owner) amount) (err ERR-BURN-EXCEEDS-BALANCE))
    (var-set total-burned (+ (var-get total-burned) amount))
    (ft-burn? resolve amount owner)))

(define-public (set-minter (new-minter principal))
  (begin
    (asserts! (is-current-minter) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (var-get minter-locked)) (err ERR-MINTER-LOCKED))
    (assert-not-zero-address new-minter)
    (var-set token-minter (some new-minter))
    (ok true)))

(define-public (lock-minter-permanently)
  (begin
    (asserts! (is-current-minter) (err ERR-NOT-AUTHORIZED))
    (var-set minter-locked true)
    (ok true)))

(define-public (pause-contract)
  (begin
    (asserts! (or (is-owner) (is-current-minter)) (err ERR-NOT-AUTHORIZED))
    (var-set contract-paused true)
    (ok true)))

(define-public (unpause-contract)
  (begin
    (asserts! (or (is-owner) (is-current-minter)) (err ERR-NOT-AUTHORIZED))
    (var-set contract-paused false)
    (ok true)))

(define-public (transfer-ownership (new-owner principal))
  (begin
    (asserts! (is-owner) (err ERR-NOT-AUTHORIZED))
    (assert-not-zero-address new-owner)
    (var-set contract-owner new-owner)
    (ok true)))