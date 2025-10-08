import { describe, it, expect, beforeEach } from "vitest";
import { stringUtf8CV, uintCV, principalCV, someCV, OptionalCV, SomeCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_STATUS = 103;
const ERR_INVALID_DESCRIPTION = 104;
const ERR_INVALID_CATEGORY = 105;
const ERR_INVALID_PRIORITY = 106;
const ERR_INVALID_PROVIDER = 108;
const ERR_COMPLAINT_NOT_FOUND = 109;
const ERR_INVALID_UPDATE = 110;
const ERR_INVALID_RESOLVER = 111;

interface Complaint {
  submitter: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  timestamp: number;
  resolver: string | null;
  provider: string | null;
  resolutionDetails: string | null;
  createdAt: number;
}

interface ComplaintUpdate {
  updatedBy: string;
  oldStatus: string;
  newStatus: string;
  updateTimestamp: number;
}

interface Result<T> {
  ok: boolean;
  value: T | number;
}

class ComplaintRegistryMock {
  state: {
    nextComplaintId: number;
    admin: string;
    resolverContract: string | null;
    complaints: Map<number, Complaint>;
    complaintUpdates: Map<number, ComplaintUpdate>;
  } = {
    nextComplaintId: 0,
    admin: "ST1TEST",
    resolverContract: null,
    complaints: new Map(),
    complaintUpdates: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  events: Array<{ event: string; [key: string]: any }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextComplaintId: 0,
      admin: "ST1TEST",
      resolverContract: null,
      complaints: new Map(),
      complaintUpdates: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.events = [];
  }

  setResolverContract(contract: string): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (contract === "SP000000000000000000002Q6VF78") return { ok: false, value: ERR_INVALID_PROVIDER };
    this.state.resolverContract = contract;
    return { ok: true, value: true };
  }

  submitComplaint(description: string, category: string, priority: string, provider: string | null): Result<number> {
    if (!description || description.length > 500) return { ok: false, value: ERR_INVALID_DESCRIPTION };
    if (!["product", "service", "delivery", "billing"].includes(category)) return { ok: false, value: ERR_INVALID_CATEGORY };
    if (!["low", "medium", "high"].includes(priority)) return { ok: false, value: ERR_INVALID_PRIORITY };
    if (provider && provider === "SP000000000000000000002Q6VF78") return { ok: false, value: ERR_INVALID_PROVIDER };
    
    const id = this.state.nextComplaintId;
    const complaint: Complaint = {
      submitter: this.caller,
      description,
      category,
      priority,
      status: "open",
      timestamp: this.blockHeight,
      resolver: null,
      provider,
      resolutionDetails: null,
      createdAt: this.blockHeight,
    };
    this.state.complaints.set(id, complaint);
    this.state.nextComplaintId++;
    this.events.push({ event: "complaint-submitted", id });
    return { ok: true, value: id };
  }

  getComplaint(id: number): Complaint | null {
    return this.state.complaints.get(id) || null;
  }

  getComplaintUpdate(id: number): ComplaintUpdate | null {
    return this.state.complaintUpdates.get(id) || null;
  }

  getNextComplaintId(): Result<number> {
    return { ok: true, value: this.state.nextComplaintId };
  }

  updateComplaintStatus(id: number, newStatus: string, resolutionDetails: string | null): Result<boolean> {
    const complaint = this.state.complaints.get(id);
    if (!complaint) return { ok: false, value: ERR_COMPLAINT_NOT_FOUND };
    if (complaint.submitter !== this.caller) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (!["open", "in-progress", "resolved", "rejected"].includes(newStatus)) return { ok: false, value: ERR_INVALID_STATUS };
    if (complaint.status === newStatus) return { ok: false, value: ERR_INVALID_UPDATE };

    const updated: Complaint = { ...complaint, status: newStatus, timestamp: this.blockHeight, resolutionDetails };
    this.state.complaints.set(id, updated);
    this.state.complaintUpdates.set(id, {
      updatedBy: this.caller,
      oldStatus: complaint.status,
      newStatus,
      updateTimestamp: this.blockHeight,
    });
    this.events.push({ event: "status-updated", id, newStatus });
    return { ok: true, value: true };
  }

  assignResolver(id: number, resolver: string): Result<boolean> {
    const complaint = this.state.complaints.get(id);
    if (!complaint) return { ok: false, value: ERR_COMPLAINT_NOT_FOUND };
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (complaint.status !== "open") return { ok: false, value: ERR_INVALID_STATUS };
    if (resolver === "SP000000000000000000002Q6VF78") return { ok: false, value: ERR_INVALID_PROVIDER };

    const updated: Complaint = { ...complaint, resolver, status: "in-progress", timestamp: this.blockHeight };
    this.state.complaints.set(id, updated);
    this.events.push({ event: "resolver-assigned", id, resolver });
    return { ok: true, value: true };
  }

  resolveComplaint(id: number, resolverContractAddr: string, resolutionDetails: string): Result<boolean> {
    const complaint = this.state.complaints.get(id);
    if (!complaint) return { ok: false, value: ERR_COMPLAINT_NOT_FOUND };
    if (!this.state.resolverContract) return { ok: false, value: ERR_INVALID_RESOLVER };
    if (complaint.status !== "in-progress") return { ok: false, value: ERR_INVALID_STATUS };
    if (complaint.resolver !== this.caller) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (resolverContractAddr !== this.state.resolverContract) return { ok: false, value: ERR_INVALID_RESOLVER };

    const updated: Complaint = { ...complaint, status: "resolved", timestamp: this.blockHeight, resolutionDetails };
    this.state.complaints.set(id, updated);
    this.state.complaintUpdates.set(id, {
      updatedBy: this.caller,
      oldStatus: complaint.status,
      newStatus: "resolved",
      updateTimestamp: this.blockHeight,
    });
    this.events.push({ event: "complaint-resolved", id });
    return { ok: true, value: true };
  }

  rejectComplaint(id: number, reason: string): Result<boolean> {
    const complaint = this.state.complaints.get(id);
    if (!complaint) return { ok: false, value: ERR_COMPLAINT_NOT_FOUND };
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (complaint.status !== "in-progress") return { ok: false, value: ERR_INVALID_STATUS };

    const updated: Complaint = { ...complaint, status: "rejected", timestamp: this.blockHeight, resolutionDetails: reason };
    this.state.complaints.set(id, updated);
    this.state.complaintUpdates.set(id, {
      updatedBy: this.caller,
      oldStatus: complaint.status,
      newStatus: "rejected",
      updateTimestamp: this.blockHeight,
    });
    this.events.push({ event: "complaint-rejected", id });
    return { ok: true, value: true };
  }
}

describe("ComplaintRegistry", () => {
  let contract: ComplaintRegistryMock;

  beforeEach(() => {
    contract = new ComplaintRegistryMock();
    contract.reset();
  });

  it("submits a complaint successfully", () => {
    const result = contract.submitComplaint("Defective product", "product", "high", "ST2PROVIDER");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const complaint = contract.getComplaint(0);
    expect(complaint).toEqual({
      submitter: "ST1TEST",
      description: "Defective product",
      category: "product",
      priority: "high",
      status: "open",
      timestamp: 0,
      resolver: null,
      provider: "ST2PROVIDER",
      resolutionDetails: null,
      createdAt: 0,
    });
    expect(contract.events).toContainEqual({ event: "complaint-submitted", id: 0 });
  });

  it("rejects invalid description", () => {
    const result = contract.submitComplaint("", "product", "high", null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DESCRIPTION);
  });

  it("rejects invalid category", () => {
    const result = contract.submitComplaint("Defective product", "invalid", "high", null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_CATEGORY);
  });

  it("rejects invalid priority", () => {
    const result = contract.submitComplaint("Defective product", "product", "invalid", null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PRIORITY);
  });

  it("rejects invalid provider", () => {
    const result = contract.submitComplaint("Defective product", "product", "high", "SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PROVIDER);
  });

  it("updates complaint status successfully", () => {
    contract.submitComplaint("Defective product", "product", "high", null);
    const result = contract.updateComplaintStatus(0, "in-progress", null);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const complaint = contract.getComplaint(0);
    expect(complaint?.status).toBe("in-progress");
    const update = contract.getComplaintUpdate(0);
    expect(update).toEqual({
      updatedBy: "ST1TEST",
      oldStatus: "open",
      newStatus: "in-progress",
      updateTimestamp: 0,
    });
    expect(contract.events).toContainEqual({ event: "status-updated", id: 0, newStatus: "in-progress" });
  });

  it("rejects status update by non-submitter", () => {
    contract.submitComplaint("Defective product", "product", "high", null);
    contract.caller = "ST2FAKE";
    const result = contract.updateComplaintStatus(0, "in-progress", null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects invalid status update", () => {
    contract.submitComplaint("Defective product", "product", "high", null);
    const result = contract.updateComplaintStatus(0, "open", null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_UPDATE);
  });

  it("rejects update for non-existent complaint", () => {
    const result = contract.updateComplaintStatus(99, "in-progress", null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_COMPLAINT_NOT_FOUND);
  });

  it("assigns resolver successfully", () => {
    contract.submitComplaint("Defective product", "product", "high", null);
    const result = contract.assignResolver(0, "ST3RESOLVER");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const complaint = contract.getComplaint(0);
    expect(complaint?.resolver).toBe("ST3RESOLVER");
    expect(complaint?.status).toBe("in-progress");
    expect(contract.events).toContainEqual({ event: "resolver-assigned", id: 0, resolver: "ST3RESOLVER" });
  });

  it("rejects resolver assignment by non-admin", () => {
    contract.submitComplaint("Defective product", "product", "high", null);
    contract.caller = "ST2FAKE";
    const result = contract.assignResolver(0, "ST3RESOLVER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects resolver assignment for non-open complaint", () => {
    contract.submitComplaint("Defective product", "product", "high", null);
    contract.updateComplaintStatus(0, "in-progress", null);
    const result = contract.assignResolver(0, "ST3RESOLVER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATUS);
  });

  it("resolves complaint successfully", () => {
    contract.setResolverContract("ST4RESOLVER");
    contract.submitComplaint("Defective product", "product", "high", null);
    contract.assignResolver(0, "ST3RESOLVER");
    contract.caller = "ST3RESOLVER";
    const result = contract.resolveComplaint(0, "ST4RESOLVER", "Issue fixed");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const complaint = contract.getComplaint(0);
    expect(complaint?.status).toBe("resolved");
    expect(complaint?.resolutionDetails).toBe("Issue fixed");
    const update = contract.getComplaintUpdate(0);
    expect(update?.newStatus).toBe("resolved");
    expect(contract.events).toContainEqual({ event: "complaint-resolved", id: 0 });
  });

  it("rejects resolution without resolver contract", () => {
    contract.submitComplaint("Defective product", "product", "high", null);
    contract.assignResolver(0, "ST3RESOLVER");
    contract.caller = "ST3RESOLVER";
    const result = contract.resolveComplaint(0, "ST4RESOLVER", "Issue fixed");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_RESOLVER);
  });

  it("rejects resolution by non-assigned resolver", () => {
    contract.setResolverContract("ST4RESOLVER");
    contract.submitComplaint("Defective product", "product", "high", null);
    contract.assignResolver(0, "ST3RESOLVER");
    contract.caller = "ST2FAKE";
    const result = contract.resolveComplaint(0, "ST4RESOLVER", "Issue fixed");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects complaint successfully", () => {
    contract.submitComplaint("Defective product", "product", "high", null);
    contract.assignResolver(0, "ST3RESOLVER");
    contract.caller = "ST1TEST";
    const result = contract.rejectComplaint(0, "Invalid claim");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const complaint = contract.getComplaint(0);
    expect(complaint?.status).toBe("rejected");
    expect(complaint?.resolutionDetails).toBe("Invalid claim");
    const update = contract.getComplaintUpdate(0);
    expect(update?.newStatus).toBe("rejected");
    expect(contract.events).toContainEqual({ event: "complaint-rejected", id: 0 });
  });

  it("rejects rejection by non-admin", () => {
    contract.submitComplaint("Defective product", "product", "high", null);
    contract.assignResolver(0, "ST3RESOLVER");
    contract.caller = "ST2FAKE";
    const result = contract.rejectComplaint(0, "Invalid claim");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("sets resolver contract successfully", () => {
    const result = contract.setResolverContract("ST4RESOLVER");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.resolverContract).toBe("ST4RESOLVER");
  });

  it("rejects invalid resolver contract", () => {
    const result = contract.setResolverContract("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PROVIDER);
  });

  it("returns correct next complaint ID", () => {
    contract.submitComplaint("Defective product", "product", "high", null);
    const result = contract.getNextComplaintId();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
  });
});