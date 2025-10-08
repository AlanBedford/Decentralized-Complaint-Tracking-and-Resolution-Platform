(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-COMPLAINT u101)
(define-constant ERR-ALREADY-RESOLVED u102)
(define-constant ERR-INVALID-STATUS u103)
(define-constant ERR-INVALID-DESCRIPTION u104)
(define-constant ERR-INVALID-CATEGORY u105)
(define-constant ERR-INVALID-PRIORITY u106)
(define-constant ERR-INVALID-TIMESTAMP u107)
(define-constant ERR-INVALID-PROVIDER u108)
(define-constant ERR-COMPLAINT-NOT-FOUND u109)
(define-constant ERR-INVALID-UPDATE u110)
(define-constant ERR-INVALID-RESOLVER u111)
(define-constant ERR-RESOLUTION-REJECTED u112)

(define-data-var next-complaint-id uint u0)
(define-data-var admin principal tx-sender)
(define-data-var resolver-contract (optional principal) none)

(define-map complaints
  uint
  {
    submitter: principal,
    description: (string-utf8 500),
    category: (string-utf8 50),
    priority: (string-utf8 20),
    status: (string-utf8 20),
    timestamp: uint,
    resolver: (optional principal),
    provider: (optional principal),
    resolution-details: (optional (string-utf8 500)),
    created-at: uint
  }
)

(define-map complaint-updates
  uint
  {
    updated-by: principal,
    old-status: (string-utf8 20),
    new-status: (string-utf8 20),
    update-timestamp: uint
  }
)

(define-trait resolver-trait
  ((verify-resolution (uint principal) (response bool uint))))

(define-read-only (get-complaint (id uint))
  (map-get? complaints id))

(define-read-only (get-complaint-update (id uint))
  (map-get? complaint-updates id))

(define-read-only (get-next-complaint-id)
  (ok (var-get next-complaint-id)))

(define-private (validate-description (desc (string-utf8 500)))
  (if (and (> (len desc) u0) (<= (len desc) u500))
    (ok true)
    (err ERR-INVALID-DESCRIPTION)))

(define-private (validate-category (cat (string-utf8 50)))
  (if (or (is-eq cat "product") (is-eq cat "service") (is-eq cat "delivery") (is-eq cat "billing"))
    (ok true)
    (err ERR-INVALID-CATEGORY)))

(define-private (validate-priority (pri (string-utf8 20)))
  (if (or (is-eq pri "low") (is-eq pri "medium") (is-eq pri "high"))
    (ok true)
    (err ERR-INVALID-PRIORITY)))

(define-private (validate-status (stat (string-utf8 20)))
  (if (or (is-eq stat "open") (is-eq stat "in-progress") (is-eq stat "resolved") (is-eq stat "rejected"))
    (ok true)
    (err ERR-INVALID-STATUS)))

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
    (ok true)
    (err ERR-INVALID-TIMESTAMP)))

(define-private (validate-provider (prov principal))
  (if (not (is-eq prov 'SP000000000000000000002Q6VF78))
    (ok true)
    (err ERR-INVALID-PROVIDER)))

(define-public (set-resolver-contract (contract principal))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-provider contract))
    (var-set resolver-contract (some contract))
    (ok true)))

(define-public (submit-complaint
  (description (string-utf8 500))
  (category (string-utf8 50))
  (priority (string-utf8 20))
  (provider (optional principal)))
  (let ((id (var-get next-complaint-id)))
    (try! (validate-description description))
    (try! (validate-category category))
    (try! (validate-priority priority))
    (match provider
      prov (try! (validate-provider prov))
      true)
    (map-set complaints id
      {
        submitter: tx-sender,
        description: description,
        category: category,
        priority: priority,
        status: "open",
        timestamp: block-height,
        resolver: none,
        provider: provider,
        resolution-details: none,
        created-at: block-height
      })
    (var-set next-complaint-id (+ id u1))
    (print { event: "complaint-submitted", id: id })
    (ok id)))

(define-public (update-complaint-status
  (id uint)
  (new-status (string-utf8 20))
  (resolution-details (optional (string-utf8 500))))
  (let ((complaint (map-get? complaints id)))
    (match complaint
      c
      (begin
        (asserts! (is-eq (get submitter c) tx-sender) (err ERR-NOT-AUTHORIZED))
        (try! (validate-status new-status))
        (asserts! (not (is-eq (get status c) new-status)) (err ERR-INVALID-UPDATE))
        (map-set complaints id
          (merge c
            {
              status: new-status,
              timestamp: block-height,
              resolution-details: resolution-details
            }))
        (map-set complaint-updates id
          {
            updated-by: tx-sender,
            old-status: (get status c),
            new-status: new-status,
            update-timestamp: block-height
          })
        (print { event: "status-updated", id: id, new-status: new-status })
        (ok true))
      (err ERR-COMPLAINT-NOT-FOUND))))

(define-public (assign-resolver (id uint) (resolver principal))
  (let ((complaint (map-get? complaints id)))
    (match complaint
      c
      (begin
        (asserts! (is-eq (var-get admin) tx-sender) (err ERR-NOT-AUTHORIZED))
        (asserts! (is-eq (get status c) "open") (err ERR-INVALID-STATUS))
        (try! (validate-provider resolver))
        (map-set complaints id
          (merge c { resolver: (some resolver), status: "in-progress", timestamp: block-height }))
        (print { event: "resolver-assigned", id: id, resolver: resolver })
        (ok true))
      (err ERR-COMPLAINT-NOT-FOUND))))

(define-public (resolve-complaint
  (id uint)
  (resolver-contract-addr <resolver-trait>)
  (resolution-details (string-utf8 500)))
  (let ((complaint (map-get? complaints id))
        (resolver (unwrap! (var-get resolver-contract) (err ERR-INVALID-RESOLVER))))
    (match complaint
      c
      (begin
        (asserts! (is-eq (get status c) "in-progress") (err ERR-INVALID-STATUS))
        (asserts! (is-eq (unwrap! (get resolver c) (err ERR-INVALID-RESOLVER)) tx-sender) (err ERR-NOT-AUTHORIZED))
        (try! (contract-call? resolver-contract-addr verify-resolution id tx-sender))
        (map-set complaints id
          (merge c
            {
              status: "resolved",
              timestamp: block-height,
              resolution-details: (some resolution-details)
            }))
        (map-set complaint-updates id
          {
            updated-by: tx-sender,
            old-status: (get status c),
            new-status: "resolved",
            update-timestamp: block-height
          })
        (print { event: "complaint-resolved", id: id })
        (ok true))
      (err ERR-COMPLAINT-NOT-FOUND))))

(define-public (reject-complaint (id uint) (reason (string-utf8 500)))
  (let ((complaint (map-get? complaints id)))
    (match complaint
      c
      (begin
        (asserts! (is-eq (var-get admin) tx-sender) (err ERR-NOT-AUTHORIZED))
        (asserts! (is-eq (get status c) "in-progress") (err ERR-INVALID-STATUS))
        (map-set complaints id
          (merge c
            {
              status: "rejected",
              timestamp: block-height,
              resolution-details: (some reason)
            }))
        (map-set complaint-updates id
          {
            updated-by: tx-sender,
            old-status: (get status c),
            new-status: "rejected",
            update-timestamp: block-height
          })
        (print { event: "complaint-rejected", id: id })
        (ok true))
      (err ERR-COMPLAINT-NOT-FOUND))))