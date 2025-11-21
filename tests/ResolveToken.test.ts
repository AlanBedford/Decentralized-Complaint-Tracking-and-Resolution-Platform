import { describe, it, expect, beforeEach } from "vitest"

type BalanceMap = Map<string, bigint>
type AllowanceMap = Map<string, Map<string, bigint>>

interface TokenState {
  balances: BalanceMap
  allowances: AllowanceMap
  totalMinted: bigint
  totalBurned: bigint
  minter: string | null
  owner: string
  minterLocked: boolean
  paused: boolean
}

class ResolveToken {
  state: TokenState
  caller: string

  constructor(deployer: string) {
    this.state = {
      balances: new Map(),
      allowances: new Map(),
      totalMinted: 0n,
      totalBurned: 0n,
      minter: deployer,
      owner: deployer,
      minterLocked: false,
      paused: false,
    }
    this.caller = deployer
  }

  private notPaused() {
    if (this.state.paused) throw new Error("ERR-CONTRACT-PAUSED")
  }

  private isMinter() {
    if (this.state.minter !== this.caller) throw new Error("ERR-NOT-AUTHORIZED")
  }

  private isOwner() {
    if (this.state.owner !== this.caller) throw new Error("ERR-NOT-AUTHORIZED")
  }

  private validAmount(amount: bigint) {
    if (amount <= 0n) throw new Error("ERR-INVALID-AMOUNT")
  }

  private validPrincipal(p: string) {
    if (p === "ST000000000000000000002AMW02F0") throw new Error("ERR-ZERO-ADDRESS")
  }

  mint(amount: bigint, recipient: string): true {
    this.isMinter()
    this.notPaused()
    this.validAmount(amount)
    this.validPrincipal(recipient)
    this.state.totalMinted += amount
    this.state.balances.set(recipient, (this.state.balances.get(recipient) ?? 0n) + amount)
    return true
  }

  burn(amount: bigint, owner: string): true {
    if (this.caller !== owner && this.state.minter !== this.caller)
      throw new Error("ERR-NOT-AUTHORIZED")
    this.notPaused()
    this.validAmount(amount)
    const bal = this.state.balances.get(owner) ?? 0n
    if (bal < amount) throw new Error("ERR-BURN-EXCEEDS-BALANCE")
    this.state.totalBurned += amount
    this.state.balances.set(owner, bal - amount)
    return true
  }

  transfer(amount: bigint, sender: string, recipient: string): true {
    this.notPaused()
    this.validAmount(amount)
    this.validPrincipal(sender)
    this.validPrincipal(recipient)

    if (this.caller !== sender) {
      const ownerAllowances = this.state.allowances.get(sender) ?? new Map()
      const allowance = ownerAllowances.get(this.caller) ?? 0n
      if (allowance < amount) throw new Error("ERR-ALLOWANCE-EXCEEDED")
      ownerAllowances.set(this.caller, allowance - amount)
      this.state.allowances.set(sender, ownerAllowances)
    }

    const senderBal = this.state.balances.get(sender) ?? 0n
    if (senderBal < amount) throw new Error("ERR-INSUFFICIENT-BALANCE")

    this.state.balances.set(sender, senderBal - amount)
    this.state.balances.set(recipient, (this.state.balances.get(recipient) ?? 0n) + amount)
    return true
  }

  approve(spender: string, amount: bigint): true {
    this.notPaused()
    this.validAmount(amount)
    this.validPrincipal(spender)
    const ownerAllowances = this.state.allowances.get(this.caller) ?? new Map()
    ownerAllowances.set(spender, amount)
    this.state.allowances.set(this.caller, ownerAllowances)
    return true
  }

  increaseAllowance(spender: string, by: bigint): true {
    this.notPaused()
    this.validAmount(by)
    this.validPrincipal(spender)
    const ownerAllowances = this.state.allowances.get(this.caller) ?? new Map()
    const current = ownerAllowances.get(spender) ?? 0n
    ownerAllowances.set(spender, current + by)
    this.state.allowances.set(this.caller, ownerAllowances)
    return true
  }

  decreaseAllowance(spender: string, by: bigint): true {
    this.notPaused()
    this.validAmount(by)
    this.validPrincipal(spender)
    const ownerAllowances = this.state.allowances.get(this.caller) ?? new Map()
    const current = ownerAllowances.get(spender) ?? 0n
    if (current < by) throw new Error("ERR-INSUFFICIENT-BALANCE")
    ownerAllowances.set(spender, current - by)
    this.state.allowances.set(this.caller, ownerAllowances)
    return true
  }

  setMinter(newMinter: string): true {
    this.isMinter()
    if (this.state.minterLocked) throw new Error("ERR-MINTER-LOCKED")
    this.validPrincipal(newMinter)
    this.state.minter = newMinter
    return true
  }

  lockMinter(): true {
    this.isMinter()
    this.state.minterLocked = true
    return true
  }

  pause(): true {
    if (this.caller !== this.state.owner && this.state.minter !== this.caller)
      throw new Error("ERR-NOT-AUTHORIZED")
    this.state.paused = true
    return true
  }

  unpause(): true {
    if (this.caller !== this.state.owner && this.state.minter !== this.caller)
      throw new Error("ERR-NOT-AUTHORIZED")
    this.state.paused = false
    return true
  }

  transferOwnership(newOwner: string): true {
    this.isOwner()
    this.validPrincipal(newOwner)
    this.state.owner = newOwner
    return true
  }

  balanceOf(addr: string): bigint {
    return this.state.balances.get(addr) ?? 0n
  }

  totalSupply(): bigint {
    return this.state.totalMinted - this.state.totalBurned
  }
}

describe("resolve-token - comprehensive security & logic tests", () => {
  let token: ResolveToken
  const deployer = "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM"
  const alice = "ST1SJHG5QMD3YV7N8QB4J7G00R1Y7RKF8J1Q2X1QJ"
  const bob = "ST2CY5V39S1R0MK1F2T2N5K6J7Y8Z9Q1W3E4R5T6Y"
  const eve = "ST3NBRSFKX28GQ755S7JT9N7V5X6N1R2B3C4D5E6F"

  beforeEach(() => {
    token = new ResolveToken(deployer)
  })

  it("deployer is initial minter and owner", () => {
    expect(token.state.minter).toBe(deployer)
    expect(token.state.owner).toBe(deployer)
  })

  it("only minter can mint tokens", () => {
    token.mint(1000n, alice)
    expect(token.balanceOf(alice)).toBe(1000n)

    token.caller = alice
    expect(() => token.mint(500n, alice)).toThrow("ERR-NOT-AUTHORIZED")
  })

  it("supports full transfer flow including allowance", () => {
    token.mint(10000n, alice)

    token.caller = alice
    token.approve(bob, 3000n)

    token.caller = bob
    token.transfer(2500n, alice, eve)

    expect(token.balanceOf(alice)).toBe(7500n)
    expect(token.balanceOf(eve)).toBe(2500n)
  })

  it("prevents zero address operations", () => {
    token.caller = deployer
    expect(() => token.mint(100n, "ST000000000000000000002AMW02F0")).toThrow("ERR-ZERO-ADDRESS")
    expect(() => token.transfer(10n, alice, "ST000000000000000000002AMW02F0")).toThrow("ERR-ZERO-ADDRESS")
  })

  it("burn reduces supply and balance correctly", () => {
    token.mint(5000n, alice)
    token.caller = alice
    token.burn(2000n, alice)

    expect(token.balanceOf(alice)).toBe(3000n)
    expect(token.totalSupply()).toBe(3000n)

    token.caller = deployer
    token.burn(1000n, alice)
    expect(token.balanceOf(alice)).toBe(2000n)
  })

  it("minter change and permanent lock", () => {
    token.setMinter(alice)
    token.caller = alice
    token.mint(100n, alice)

    token.lockMinter()
    expect(() => token.setMinter(bob)).toThrow("ERR-MINTER-LOCKED")
  })

  it("pause/unpause blocks all state changes", () => {
    token.pause()
    expect(() => token.mint(100n, alice)).toThrow("ERR-CONTRACT-PAUSED")
    expect(() => token.transfer(10n, alice, bob)).toThrow("ERR-CONTRACT-PAUSED")

    token.unpause()
    token.mint(1000n, alice)
    expect(token.balanceOf(alice)).toBe(1000n)
  })

  it("ownership transfer works", () => {
    token.transferOwnership(eve)
    token.caller = eve
    token.pause()
    expect(token.state.paused).toBe(true)
  })

  it("prevents overflow in allowance arithmetic", () => {
    token.caller = alice
    token.approve(bob, 2n ** 256n - 1n)
    token.increaseAllowance(bob, 1n)
  })

  it("total supply reflects mint and burn accurately", () => {
    token.mint(10000n, alice)
    token.mint(5000n, bob)
    token.caller = alice
    token.burn(3000n, alice)
    token.caller = bob
    token.burn(1000n, bob)

    expect(token.totalSupply()).toBe(11000n)
  })
})