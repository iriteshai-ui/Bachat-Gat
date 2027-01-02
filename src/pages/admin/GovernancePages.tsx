import React, { useEffect, useRef, useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Download, Lock, Plus, ShieldAlert, ShieldCheck, Trash2, Unlock, Upload, XCircle } from 'lucide-react';
import { useApp } from '../../services/appContext';
import { parseBackupText, type BackupPreview } from '../../services/backup';
import type { DatabaseState } from '../../domain/types';
import {
  AccessRestricted,
  Badge,
  Button,
  Card,
  FormField,
  Modal,
  PageHeader,
  StatusBadge,
  Tabs,
  inputCls,
} from '../../components/ui';
import { DEFAULT_ID_CONFIG, generateMemberCode, generateShgCode, getOrgIdConfig } from '../../domain/idGenerator';
import { calculateLoanEmiPaise } from '../../domain/accounting';
import { effectiveMakerCheckerEnabled, evaluateModuleAccess, getPlanForOrg } from '../../domain/entitlements';
import { canAccessScopeRecord } from '../../domain/rbac';
import { formatCurrency, formatDate, formatDateTime, isValidEmail, isValidMobile, normalizeMobile, parseNumericInput, toPaise, uid, validateNonNegativeAmount, validatePercentRange } from '../../domain/money';
import type {
  ApprovalRequest,
  CustomFieldDefinition,
  CustomFieldEntity,
  CustomFieldType,
  LoanRecord,
  Member,
  PermissionAction,
  PermissionResource,
  RoleDefinition,
  Shg,
  ShgMemberApplication,
  WorkflowEntityType,
} from '../../domain/types';

// ============================================================
// 1. Maker-Checker Approval Workflows Queue
// ============================================================
export const ApprovalsPage: React.FC = () => {
  const { db, currentOrg, currentUser, currentMembership, session, can, checkLimit, mutateDb, notify, language, isPlatformAdmin, demoMode } = useApp();
  const { t } = useTranslation();
  const [actingId, setActingId] = useState<string | null>(null);
  const viewPerm = can('approvals', 'view');

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  // Approvals queue scope: cluster/SHG checkers only see requests in
  // their assigned scope (org admin unchanged). A request the user
  // themselves submitted stays visible so makers can track it.
  const inApprovalScope = (rec: { clusterId?: string; shgId?: string; memberId?: string }) =>
    canAccessScopeRecord(viewPerm.scope, currentMembership, rec, { shgs: db.shgs, members: db.members });
  const requests = db.approvalRequests.filter(
    (a) =>
      a.organizationId === currentOrg.id &&
      (inApprovalScope(a) || a.requestedByUserId === currentUser?.id)
  );
  const pendingApplications = db.applications.filter(
    (a) =>
      a.organizationId === currentOrg.id &&
      (a.status === 'submitted' || a.status === 'under_review') &&
      inApprovalScope(a)
  );
  // Maker-checker is effective only when platform module + plan feature +
  // org toggle all allow it; the org toggle alone cannot grant the plan
  // feature, and a plan without it means self-approval is not blocked here.
  const entitlementCtx = {
    org: currentOrg,
    plan: getPlanForOrg(currentOrg, db.subscriptionPlans),
    platformSettings: db.platformSettings,
    isPlatformAdmin,
    demoMode,
  };
  const makerCheckerOn = effectiveMakerCheckerEnabled(entitlementCtx);
  const makerCheckerDecision = evaluateModuleAccess(entitlementCtx, 'makerChecker');

  // Underlying resource whose 'approve' permission designates a checker
  // for each workflow entity (treasurer/org-admin/cluster-admin for loans,
  // treasurer/org-admin for vouchers, secretary for member onboarding...).
  const checkerResourceFor = (entityType: WorkflowEntityType): PermissionResource => {
    switch (entityType) {
      case 'loan': return 'loans';
      case 'expense': return 'expenses';
      case 'member_registration':
      case 'profile_update': return 'members';
      case 'shg_registration': return 'shgs';
      default: return 'transactions';
    }
  };


  // ----------------------------------------------------------
  // Application/request approval effects. Approving must DO
  // something real (create the SHG/member/loan, apply the profile
  // change) or fail with an error toast and stay pending. Every
  // effect is idempotent: decided applications and records already
  // created from an application (sourceApplicationId) never duplicate.
  // ----------------------------------------------------------
  type ApplicationEffect =
    | { error: string }
    | {
        successMessage: string;
        auditAction: string;
        auditDetails: string;
        apply: (prev: DatabaseState) => DatabaseState;
      };

  const buildApplicationEffect = (
    app: ShgMemberApplication,
    decision: 'approved' | 'rejected'
  ): ApplicationEffect => {
    if (app.status === 'approved' || app.status === 'rejected') {
      return { error: i18n.t('ui.applicationAlreadyStatus', { ref: app.referenceNumber, status: i18n.t(`status.${app.status}`, app.status) }) };
    }
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const markDecided = (prev: DatabaseState): DatabaseState => ({
      ...prev,
      applications: prev.applications.map((a) =>
        a.id === app.id
          ? { ...a, status: decision, reviewedByName: currentUser?.name, reviewedAt: now }
          : a
      ),
    });
    // Guard inside the updater so a double-click/race cannot duplicate.
    const guarded = (
      create: (prev: DatabaseState) => DatabaseState
    ): ((prev: DatabaseState) => DatabaseState) => (prev) => {
      const current = prev.applications.find((a) => a.id === app.id);
      if (!current || current.status === 'approved' || current.status === 'rejected') return prev;
      return markDecided(create(prev));
    };

    if (decision === 'rejected') {
      return {
        successMessage: i18n.t('ui.applicationRejectedRef', { ref: app.referenceNumber }),
        auditAction: 'APPLICATION_REJECTED',
        auditDetails: `Rejected ${app.applicationType} ${app.referenceNumber} (${app.applicantName})`,
        apply: guarded((prev) => prev),
      };
    }

    if (app.applicationType === 'shg_registration') {
      const shgName = String(app.payload.shgName || app.payload.name || app.applicantName).trim();
      if (!shgName) return { error: 'Cannot approve: proposed SHG name is missing.' };
      const requestedClusterId = app.clusterId || String(app.payload.clusterId || '');
      const cluster =
        db.clusters.find(
          (c) => c.id === requestedClusterId && c.organizationId === currentOrg.id && c.status === 'active'
        ) ||
        // Fallback to any active cluster ONLY when the application did
        // not name one — never silently place the SHG in another
        // cluster than the applicant/checker scope.
        (!requestedClusterId
          ? db.clusters.find((c) => c.organizationId === currentOrg.id && c.status === 'active')
          : undefined);
      if (!cluster) {
        return {
          error: requestedClusterId
            ? i18n.t('ui.cannotApproveTheClusterNamedInThisApplicatioe2cbc2') : i18n.t('ui.cannotApproveThisOrganizationHasNoActiveClus26dfa2'),
        };
      }
      const duplicate = db.shgs.find(
        (shg) => shg.organizationId === currentOrg.id && shg.nameEn.trim().toLowerCase() === shgName.toLowerCase()
      );
      if (duplicate) {
        return { error: i18n.t('ui.cannotApproveShgExists', { name: shgName, code: duplicate.code }) };
      }
      const limit = checkLimit('maxShgs', db.shgs.filter((shg) => shg.organizationId === currentOrg.id).length);
      if (!limit.allowed) {
        return { error: i18n.t('ui.cannotApprovePlanShgLimit', { current: limit.current, max: limit.max }) };
      }
      const code = generateShgCode(currentOrg, cluster, shgName, db.shgs);
      const monthlySavingsPaise =
        typeof app.payload.monthlySavingsPaise === 'number' && app.payload.monthlySavingsPaise > 0
          ? app.payload.monthlySavingsPaise
          : typeof app.payload.monthlySavingsAmount === 'number' && app.payload.monthlySavingsAmount > 0
            ? toPaise(app.payload.monthlySavingsAmount)
            : currentOrg.monthlySavingsTargetPaise;
      const newShg: Shg = {
        id: uid('shg'),
        organizationId: currentOrg.id,
        clusterId: cluster.id,
        code,
        nameEn: shgName,
        nameMr: String(app.payload.shgNameMr || shgName),
        village: String(app.payload.village || ''),
        formationDate: today,
        meetingDay: String(app.payload.meetingDay || '5th of every month'),
        monthlySavingsAmountPaise: monthlySavingsPaise,
        defaultLoanInterestRate: currentOrg.defaultInterestRateAnnual,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        customValues: {
          sourceApplicationId: app.id,
          contactName: app.applicantName,
          contactMobile: normalizeMobile(app.mobile),
        },
      };
      return {
        successMessage: i18n.t('ui.shgCreatedUnderCluster', { name: shgName, code, cluster: cluster.nameEn }),
        auditAction: 'PUBLIC_SHG_APPROVED',
        auditDetails: `Approved SHG registration ${app.referenceNumber}; created SHG ${code} in cluster ${cluster.code}`,
        apply: guarded((prev) =>
          prev.shgs.some((shg) => shg.customValues?.sourceApplicationId === app.id)
            ? prev
            : { ...prev, shgs: [...prev.shgs, newShg] }
        ),
      };
    }

    if (app.applicationType === 'member_registration') {
      if (!isValidMobile(app.mobile)) {
        return { error: i18n.t('ui.cannotApproveMobileInvalid', { mobile: app.mobile }) };
      }
      const dup = db.members.find(
        (m) => m.organizationId === currentOrg.id && normalizeMobile(m.mobile) === normalizeMobile(app.mobile)
      );
      if (dup) {
        return { error: i18n.t('ui.cannotApproveMobileBelongs', { mobile: normalizeMobile(app.mobile), code: dup.memberCode, name: dup.fullNameEn }) };
      }
      const targetShg =
        db.shgs.find((shg) => shg.id === app.shgId && shg.organizationId === currentOrg.id && shg.status === 'active') ||
        db.shgs.find((shg) => shg.clusterId === app.clusterId && shg.organizationId === currentOrg.id && shg.status === 'active') ||
        // Any-SHG fallback only for applications naming neither SHG
        // nor cluster (visible to org-wide checkers only).
        (!app.shgId && !app.clusterId
          ? db.shgs.find((shg) => shg.organizationId === currentOrg.id && shg.status === 'active')
          : undefined);
      if (!targetShg) {
        return { error: 'Cannot approve: this organization has no active SHG to add the member to.' };
      }
      const limit = checkLimit('maxMembers', db.members.filter((m) => m.organizationId === currentOrg.id).length);
      if (!limit.allowed) {
        return { error: i18n.t('ui.cannotApprovePlanMemberLimit', { current: limit.current, max: limit.max }) };
      }
      const code = generateMemberCode(currentOrg, targetShg, db.members);
      const newMember: Member = {
        id: uid('mbr'),
        organizationId: currentOrg.id,
        clusterId: targetShg.clusterId,
        shgId: targetShg.id,
        memberCode: code,
        fullNameEn: app.applicantName,
        fullNameMr: app.applicantName,
        guardianName: '',
        gender: 'female',
        dateOfBirth: '1992-01-01',
        mobile: normalizeMobile(app.mobile),
        email: app.email,
        address: String(app.payload.village || ''),
        aadhaarMasked: 'XXXX-XXXX-0000',
        roleInShg: 'member',
        joinDate: today,
        portalAccessEnabled: true,
        openingSavingsPaise: 0,
        validated: true,
        validatedAt: today,
        validatedByName: currentUser?.name,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        customValues: { sourceApplicationId: app.id },
      };
      return {
        successMessage: i18n.t('ui.memberCreatedInShg', { code, name: app.applicantName, shg: targetShg.nameEn }),
        auditAction: 'PUBLIC_MEMBER_APPROVED',
        auditDetails: `Approved member registration ${app.referenceNumber}; created member ${code}`,
        apply: guarded((prev) =>
          prev.members.some((m) => m.customValues?.sourceApplicationId === app.id)
            ? prev
            : { ...prev, members: [...prev.members, newMember] }
        ),
      };
    }

    if (app.applicationType === 'loan_request') {
      const member = db.members.find((m) => m.id === app.memberId && m.organizationId === currentOrg.id);
      if (!member) {
        return { error: 'Cannot approve: the requesting member record was not found in this organization.' };
      }
      if (member.status !== 'active') {
        return { error: i18n.t('ui.cannotApproveMemberStatus', { code: member.memberCode, status: i18n.t(`status.${member.status}`, member.status) }) };
      }
      const amountPaise =
        typeof app.payload.amountPaise === 'number' && app.payload.amountPaise > 0
          ? Math.round(app.payload.amountPaise)
          : typeof app.payload.amount === 'number' && app.payload.amount > 0
            ? toPaise(app.payload.amount)
            : 0;
      if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
        return { error: 'Cannot approve: requested loan amount is missing or invalid. Ask the member to submit a fresh request with an amount.' };
      }
      const tenureMonths =
        typeof app.payload.tenureMonths === 'number' && app.payload.tenureMonths >= 1 && app.payload.tenureMonths <= 120
          ? Math.round(app.payload.tenureMonths)
          : 12;
      const purpose = String(app.payload.purpose || app.payload.details || 'Member loan request').trim() || 'Member loan request';
      const rate = currentOrg.defaultInterestRateAnnual;
      const emiPaise = calculateLoanEmiPaise(amountPaise, rate, tenureMonths, currentOrg.interestCalculationMethod, 'annual');
      const orgLoans = db.loans.filter((l) => l.organizationId === currentOrg.id);
      let seq = orgLoans.length + 1;
      let loanNumber = `LN-${new Date().getFullYear()}-${String(seq).padStart(3, '0')}`;
      while (orgLoans.some((l) => l.loanNumber === loanNumber)) {
        seq += 1;
        loanNumber = `LN-${new Date().getFullYear()}-${String(seq).padStart(3, '0')}`;
      }
      const loan: LoanRecord = {
        id: uid('ln'),
        organizationId: currentOrg.id,
        clusterId: member.clusterId,
        shgId: member.shgId,
        memberId: member.id,
        loanNumber,
        purpose,
        principalPaise: amountPaise,
        interestRateAnnual: rate,
        interestRatePeriod: 'annual',
        interestMethod: currentOrg.interestCalculationMethod,
        tenureMonths,
        repaymentFrequency: 'monthly',
        emiPaise,
        disbursementDate: today,
        interestStartDate: today,
        dueDate: new Date(new Date(today).getTime() + tenureMonths * 30 * 86400000).toISOString().slice(0, 10),
        outstandingPrincipalPaise: amountPaise,
        totalInterestAccruedPaise: Math.max(0, emiPaise * tenureMonths - amountPaise),
        totalInterestPaidPaise: 0,
        status: 'pending_approval',
        customValues: { sourceApplicationId: app.id, sourceReference: app.referenceNumber },
      };
      // Maker is the member, checker sanctions/disburses from Approvals.
      const memberUserId = db.memberships.find(
        (m) => m.organizationId === currentOrg.id && m.linkedMemberId === member.id
      )?.userId;
      const approval: ApprovalRequest = {
        id: uid('apr'),
        organizationId: currentOrg.id,
        clusterId: member.clusterId,
        shgId: member.shgId,
        entityType: 'loan',
        entityId: loan.id,
        title: `Loan Application: ${member.fullNameEn} (${loanNumber})`,
        summary: `${purpose} — ${formatCurrency(amountPaise, language)} for ${tenureMonths} months @ ${rate}%`,
        amountPaise,
        requestedByUserId: memberUserId || `member:${member.id}`,
        requestedByName: member.fullNameEn,
        currentStepOrder: 1,
        totalSteps: 1,
        requiredRoleCode: 'treasurer',
        status: 'pending',
        history: [
          {
            stepOrder: 0,
            action: 'submitted',
            actorUserId: memberUserId || `member:${member.id}`,
            actorName: member.fullNameEn,
            roleCode: 'member',
            comment: `Converted from member request ${app.referenceNumber}`,
            timestamp: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      return {
        successMessage: i18n.t('ui.loanApplicationCreatedPending', { number: loanNumber, name: member.fullNameEn, amount: formatCurrency(amountPaise, language) }),
        auditAction: 'MEMBER_LOAN_REQUEST_APPROVED',
        auditDetails: `Approved loan request ${app.referenceNumber}; created pending loan ${loanNumber} for ${member.memberCode}`,
        apply: guarded((prev) =>
          prev.loans.some((l) => l.customValues?.sourceApplicationId === app.id)
            ? prev
            : {
                ...prev,
                loans: [loan, ...prev.loans],
                approvalRequests: [approval, ...prev.approvalRequests],
              }
        ),
      };
    }

    // profile_update: apply the requested change to the member record.
    const member = db.members.find((m) => m.id === app.memberId && m.organizationId === currentOrg.id);
    if (!member) {
      return { error: 'Cannot approve: the member record for this profile request was not found.' };
    }
    const details = String(app.payload.details || '');
    const payloadText = (keys: string[]): string => {
      for (const k of keys) {
        const v = app.payload[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return '';
    };
    const newMobileRaw =
      payloadText(['newMobile', 'mobileNumber', 'phone']) ||
      (details.match(/(?:\+91[\s-]?)?[6-9]\d{9}/)?.[0] ?? '');
    const newEmail =
      payloadText(['newEmail', 'email']) ||
      (details.match(/[^\s@]+@[^\s@]+\.[^\s@]+/)?.[0] ?? '');
    const newAddress =
      payloadText(['newAddress', 'address']) ||
      (details.match(/address\s*(?:to|:|=)\s*(.+)$/i)?.[1]?.trim() ?? '');
    const newName =
      payloadText(['newName', 'fullNameEn', 'name']) ||
      (details.match(/name\s*(?:to|:|=)\s*([A-Za-z][A-Za-z .']+)$/i)?.[1]?.trim() ?? '');

    const updates: Partial<Member> = {};
    const changedFields: string[] = [];
    if (newMobileRaw) {
      if (!isValidMobile(newMobileRaw)) {
        return { error: i18n.t('ui.cannotApproveRequestedMobileInvalid', { mobile: newMobileRaw }) };
      }
      const normalized = normalizeMobile(newMobileRaw);
      const dup = db.members.find(
        (m) => m.organizationId === currentOrg.id && m.id !== member.id && normalizeMobile(m.mobile) === normalized
      );
      if (dup) {
        return { error: i18n.t('ui.cannotApproveRequestedMobileBelongs', { mobile: normalized, code: dup.memberCode, name: dup.fullNameEn }) };
      }
      if (normalized !== normalizeMobile(member.mobile)) {
        updates.mobile = normalized;
        changedFields.push('mobile');
      }
    }
    if (newEmail) {
      if (!isValidEmail(newEmail)) {
        return { error: i18n.t('ui.cannotApproveEmailInvalid', { email: newEmail }) };
      }
      if (newEmail !== (member.email || '')) {
        updates.email = newEmail;
        changedFields.push('email');
      }
    }
    if (newAddress && newAddress !== member.address) {
      updates.address = newAddress;
      changedFields.push('address');
    }
    if (newName && newName !== member.fullNameEn) {
      updates.fullNameEn = newName;
      changedFields.push('name');
    }
    if (changedFields.length === 0) {
      return {
        error:
          'Cannot approve: no applicable profile change could be read from this request (expected a new mobile, email, address or name). It stays pending — ask the member to specify the exact change.',
      };
    }
    return {
      successMessage: i18n.t('ui.profileUpdatedFields', { name: member.fullNameEn, fields: changedFields.join(', ') }),
      auditAction: 'PROFILE_UPDATE_APPROVED',
      auditDetails: `Approved profile request ${app.referenceNumber} for ${member.memberCode}; changed ${changedFields.join(', ')}`,
      apply: guarded((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === member.id ? { ...m, ...updates, updatedAt: now } : m
        ),
      })),
    };
  };

  const actOnApplication = (appId: string, decision: 'approved' | 'rejected') => {
    const app = pendingApplications.find((a) => a.id === appId) || db.applications.find((a) => a.id === appId);
    if (!app || actingId) return;
    const resource: PermissionResource =
      app.applicationType === 'shg_registration'
        ? 'shgs'
        : app.applicationType === 'loan_request'
          ? 'loans'
          : 'members';
    const action = decision === 'approved' ? 'approve' : 'reject';
    const approvalsPerm = can('approvals', action, { targetClusterId: app.clusterId, targetShgId: app.shgId });
    const resourcePerm = can(resource, action, { targetClusterId: app.clusterId, targetShgId: app.shgId });
    if (!approvalsPerm.allowed && !resourcePerm.allowed) {
      notify('error', resourcePerm.reason || approvalsPerm.reason || i18n.t('ui.yourRoleCannotDecideThisRequest'));
      return;
    }
    const effect = buildApplicationEffect(app, decision);
    if ('error' in effect) {
      notify('error', effect.error);
      return;
    }
    setActingId(appId);
    mutateDb(effect.apply, {
      action: effect.auditAction,
      resource,
      entityId: app.id,
      details: effect.auditDetails,
      severity: decision === 'rejected' ? 'warning' : 'info',
    });
    setActingId(null);
    notify(decision === 'approved' ? 'success' : 'warning', effect.successMessage);
  };

  const actOnRequest = (reqId: string, decision: 'approved' | 'rejected') => {
    const req = requests.find((r) => r.id === reqId);
    if (!req) return;
    if (req.status !== 'pending') {
      notify('error', i18n.t('ui.requestAlreadyStatus', { status: i18n.t(`status.${req.status}`, req.status) }));
      return;
    }
    const perm = can('approvals', decision === 'approved' ? 'approve' : 'reject', {
      targetClusterId: req.clusterId,
      targetShgId: req.shgId,
      amountPaise: req.amountPaise,
      createdByUserId: makerCheckerOn ? req.requestedByUserId : undefined,
    });
    if (!perm.allowed) {
      notify('error', perm.reason || t('finance.selfApprovalBlocked'));
      return;
    }
    // Checker-role enforcement: holding approvals:approve is not enough.
    // The actor must be the designated checker role for this request, an
    // org/platform admin, or hold 'approve' on the underlying resource
    // (which also enforces scope + role amount limit + no self-approval).
    // This stops e.g. an Accountant or Secretary approving a loan.
    const effectiveRoleCodes = session.activeRoleCode
      ? [session.activeRoleCode]
      : currentMembership?.roleCodes || [];
    const isDesignatedChecker =
      effectiveRoleCodes.includes(req.requiredRoleCode) ||
      effectiveRoleCodes.includes('org_admin') ||
      effectiveRoleCodes.includes('platform_super_admin');
    const checkerPerm = can(checkerResourceFor(req.entityType), 'approve', {
      targetClusterId: req.clusterId,
      targetShgId: req.shgId,
      amountPaise: req.amountPaise,
      createdByUserId: makerCheckerOn ? req.requestedByUserId : undefined,
    });
    if (!isDesignatedChecker && !checkerPerm.allowed) {
      notify(
        'error',
        checkerPerm.reason === 'Exceeds role approval amount limit'
          ? i18n.t('ui.approvalBlockedLimit', { limit: checkerPerm.maxApprovalAmountPaise ? i18n.t('ui.ofAmount', { amount: formatCurrency(checkerPerm.maxApprovalAmountPaise, language) }) : '' })
          : i18n.t('ui.approvalBlockedChecker', { role: req.requiredRoleCode.replace(/_/g, ' ') })
      );
      return;
    }
    if (isDesignatedChecker && !checkerPerm.allowed && checkerPerm.reason === 'Exceeds role approval amount limit') {
      notify('error', i18n.t('ui.approvalBlockedLimit', { limit: checkerPerm.maxApprovalAmountPaise ? i18n.t('ui.ofAmount', { amount: formatCurrency(checkerPerm.maxApprovalAmountPaise, language) }) : '' }));
      return;
    }

    const linkedApp = db.applications.find(
      (a) => a.id === req.entityId && a.organizationId === currentOrg.id
    );
    if (linkedApp) {
      const effect = buildApplicationEffect(linkedApp, decision);
      if ('error' in effect) {
        notify('error', effect.error);
        return;
      }
      const decidedAt = new Date().toISOString();
      mutateDb(
        (prev) => {
          const next = effect.apply(prev);
          return {
            ...next,
            approvalRequests: next.approvalRequests.map((a) =>
              a.id === reqId
                ? {
                    ...a,
                    status: decision,
                    updatedAt: decidedAt,
                    history: [
                      ...a.history,
                      {
                        stepOrder: a.currentStepOrder,
                        action: decision,
                        actorUserId: currentUser?.id || 'sys',
                        actorName: currentUser?.name || 'System',
                        roleCode: session.activeRoleCode || 'approver',
                        timestamp: decidedAt,
                      },
                    ],
                  }
                : a
            ),
          };
        },
        {
          action: effect.auditAction,
          resource: 'approvals',
          entityId: linkedApp.id,
          details: effect.auditDetails,
          severity: decision === 'rejected' ? 'warning' : 'info',
        }
      );
      notify(decision === 'approved' ? 'success' : 'warning', effect.successMessage);
      return;
    }

    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const targetLoan = req.entityType === 'loan' ? db.loans.find((l) => l.id === req.entityId) : undefined;
    const shouldDisburseLoan = Boolean(decision === 'approved' && targetLoan && !targetLoan.transactionId);
    const disbTxId = shouldDisburseLoan ? uid('tx') : undefined;

    mutateDb(
      (prev) => {
        const extraTx =
          shouldDisburseLoan && targetLoan && disbTxId
            ? [
                {
                  id: disbTxId,
                  organizationId: currentOrg.id,
                  clusterId: targetLoan.clusterId,
                  shgId: targetLoan.shgId,
                  memberId: targetLoan.memberId,
                  voucherNumber: `LND-${today.slice(2, 4)}${today.slice(5, 7)}-${String(prev.transactions.length + 1).padStart(3, '0')}`,
                  transactionDate: today,
                  financialYear: '2026-27',
                  type: 'loan_disbursement' as const,
                  paymentMode: 'bank' as const,
                  amountPaise: targetLoan.principalPaise,
                  narration: `Loan ${targetLoan.loanNumber} sanctioned & disbursed (${targetLoan.purpose})`,
                  status: 'posted' as const,
                  entries: [
                    {
                      id: uid('le'),
                      transactionId: disbTxId,
                      organizationId: currentOrg.id,
                      clusterId: targetLoan.clusterId,
                      shgId: targetLoan.shgId,
                      memberId: targetLoan.memberId,
                      accountHeadId: `ah_${currentOrg.id}_1004`,
                      debitPaise: targetLoan.principalPaise,
                      creditPaise: 0,
                      description: `Loan disbursement ${targetLoan.loanNumber}`,
                      postingDate: today,
                    },
                    {
                      id: uid('le'),
                      transactionId: disbTxId,
                      organizationId: currentOrg.id,
                      clusterId: targetLoan.clusterId,
                      shgId: targetLoan.shgId,
                      memberId: targetLoan.memberId,
                      accountHeadId: `ah_${currentOrg.id}_1002`,
                      debitPaise: 0,
                      creditPaise: targetLoan.principalPaise,
                      description: `Bank disbursement ${targetLoan.loanNumber}`,
                      postingDate: today,
                    },
                  ],
                  createdByUserId: req.requestedByUserId,
                  createdByName: req.requestedByName,
                  approvedByUserId: currentUser?.id,
                  approvedByName: currentUser?.name,
                  createdAt: now,
                  postedAt: now,
                },
              ]
            : [];

        return {
          ...prev,
          approvalRequests: prev.approvalRequests.map((a) =>
            a.id === reqId
              ? {
                  ...a,
                  status: decision,
                  updatedAt: now,
                  history: [
                    ...a.history,
                    {
                      stepOrder: a.currentStepOrder,
                      action: decision,
                      actorUserId: currentUser?.id || 'sys',
                      actorName: currentUser?.name || 'System',
                      roleCode: session.activeRoleCode || 'approver',
                      timestamp: now,
                    },
                  ],
                }
              : a
          ),
          transactions:
            req.entityType === 'transaction' || req.entityType === 'expense'
              ? prev.transactions.map((tx) =>
                  tx.id === req.entityId
                    ? {
                        ...tx,
                        status: decision === 'approved' ? 'posted' : 'rejected',
                        approvedByUserId: currentUser?.id,
                        approvedByName: currentUser?.name,
                        postedAt: decision === 'approved' ? now : undefined,
                      }
                    : tx
                )
              : [...extraTx, ...prev.transactions],
          savingsEntries:
            req.entityType === 'transaction'
              ? prev.savingsEntries.map((se) =>
                  se.transactionId === req.entityId
                    ? { ...se, status: decision === 'approved' ? ('posted' as const) : ('rejected' as const) }
                    : se
                )
              : prev.savingsEntries,
          expenses:
            req.entityType === 'transaction' || req.entityType === 'expense'
              ? prev.expenses.map((ex) =>
                  ex.transactionId === req.entityId || ex.id === req.entityId
                    ? { ...ex, status: decision === 'approved' ? ('posted' as const) : ('rejected' as const) }
                    : ex
                )
              : prev.expenses,
          loans:
            req.entityType === 'loan'
              ? prev.loans.map((l) =>
                  l.id === req.entityId
                    ? {
                        ...l,
                        status: decision === 'approved' ? 'active' : 'rejected',
                        approvedByName: currentUser?.name,
                        sanctionedDate: decision === 'approved' ? today : l.sanctionedDate,
                        transactionId: disbTxId || l.transactionId,
                      }
                    : l
                )
              : prev.loans,
        };
      },
      {
        action: `APPROVAL_${decision.toUpperCase()}`,
        resource: 'approvals',
        entityId: req.entityId,
        details: `${decision.toUpperCase()} "${req.title}"${shouldDisburseLoan ? ' (Disbursement ledger posted)' : ''}`,
        severity: decision === 'rejected' ? 'warning' : 'info',
      }
    );
    notify(decision === 'approved' ? 'success' : 'warning', i18n.t('ui.requestDecision', { decision: i18n.t(`status.${decision}`, decision) }));
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.approvals')}
        subtitle={t('app.makerCheckerNote')}
        badge={<Badge tone={makerCheckerOn ? 'green' : 'slate'}>Maker-Checker: {makerCheckerOn ? 'ON' : 'OFF'}</Badge>}
      />
      {!makerCheckerOn && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          Maker-checker is OFF for this organization
          {makerCheckerDecision.reason ? `: ${makerCheckerDecision.reason}` : '.'} Self-approval is
          therefore not blocked in this queue. Role permissions and approval amount limits still apply.
        </div>
      )}
      <div className="space-y-3">
        {requests.length === 0 ? (
          <Card><p className="text-sm text-slate-400 text-center py-8">{t('app.noData')}</p></Card>
        ) : (
          requests.map((r) => {
            const selfBlocked = makerCheckerOn && r.requestedByUserId === currentUser?.id;
            return (
              <Card key={r.id}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-navy-900">{r.title}</span>
                      <Badge tone="navy">{r.entityType}</Badge>
                      <StatusBadge status={r.status} />
                    </div>
                    <p className="text-xs text-slate-600">{r.summary}</p>
                    <p className="text-[11px] text-slate-500">{i18n.t('ui.maker')} <strong>{r.requestedByName}</strong> • {i18n.t('ui.checker')}: <strong>{r.requiredRoleCode.replace(/_/g, ' ')}</strong> • {formatDateTime(r.createdAt, language)}
                      {r.amountPaise ? ` • Amount: ${formatCurrency(r.amountPaise, language)}` : ''}
                    </p>
                    {selfBlocked && r.status === 'pending' && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 inline-flex items-center gap-1 mt-1">
                        <ShieldAlert className="w-3.5 h-3.5" /> {t('finance.selfApprovalBlocked')} Switch role to Treasurer or Org Admin to approve.
                      </p>
                    )}
                  </div>
                  {r.status === 'pending' && (
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="success" disabled={selfBlocked} onClick={() => actOnRequest(r.id, 'approved')}>
                        <CheckCircle2 className="w-3.5 h-3.5" /> {t('app.approve')}
                      </Button>
                      <Button size="sm" variant="danger" disabled={selfBlocked} onClick={() => actOnRequest(r.id, 'rejected')}>
                        <XCircle className="w-3.5 h-3.5" /> {t('app.reject')}
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            );
          })
        )}
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-bold text-navy-900">
          Pending Applications & Member Requests ({pendingApplications.length})
        </h2>
        <p className="text-xs text-slate-500 -mt-2">
          Approving creates the real record: a new SHG (with generated code), a member, a pending
          loan application for checker sanction, or the requested profile change. If a request
          cannot be applied, it stays pending and you will see why.
        </p>
        {pendingApplications.length === 0 ? (
          <Card><p className="text-sm text-slate-400 text-center py-6">{i18n.t('ui.noPendingApplicationsOrMemberRequests')}</p></Card>
        ) : (
          pendingApplications.map((a) => (
            <Card key={a.id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-navy-900">{a.applicantName}</span>
                    <Badge tone="blue">{i18n.t(`enums.${a.applicationType}`, a.applicationType.replace(/_/g, ' '))}</Badge>
                    <Badge tone="navy">{a.referenceNumber}</Badge>
                    <StatusBadge status={a.status} />
                  </div>
                  <p className="text-xs text-slate-600">
                    Mobile: {a.mobile}
                    {a.payload.village ? ` • Village: ${String(a.payload.village)}` : ''}
                    {typeof a.payload.amount === 'number' && a.payload.amount > 0
                      ? ` • Requested: ${formatCurrency(toPaise(a.payload.amount), language)}`
                      : ''}
                  </p>
                  {a.payload.details ? (
                    <p className="text-xs text-slate-600">{String(a.payload.details)}</p>
                  ) : null}
                  <p className="text-[11px] text-slate-500">{i18n.t('ui.submittedOn', { date: formatDate(a.submittedAt, language) })}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="success" disabled={actingId === a.id} onClick={() => actOnApplication(a.id, 'approved')}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> {t('app.approve')}
                  </Button>
                  <Button size="sm" variant="danger" disabled={actingId === a.id} onClick={() => actOnApplication(a.id, 'rejected')}>
                    <XCircle className="w-3.5 h-3.5" /> {t('app.reject')}
                  </Button>
                </div>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
};

// ============================================================
// 2. Users & Configurable Data-Driven RBAC Engine
// ============================================================
export const UsersRolesPage: React.FC = () => {
  const { db, currentOrg, can, checkLimit, mutateDb, guardedMutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('users_roles', 'view');
  const [tab, setTab] = useState('roles');
  const [roleModal, setRoleModal] = useState(false);
  const [newRole, setNewRole] = useState({ code: '', nameEn: '', nameMr: '', description: '', resource: 'reports' as PermissionResource, actions: ['view', 'export'] as PermissionAction[], scope: 'organization' as 'organization' | 'cluster' | 'shg' });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const orgRoles = db.roles.filter((r) => r.level === 'organization' && (r.organizationId === null || r.organizationId === currentOrg.id));
  const orgMemberships = db.memberships.filter((m) => m.organizationId === currentOrg.id);
  const activeUserCount = new Set(orgMemberships.filter((m) => m.active).map((m) => m.userId)).size;
  const userLimit = checkLimit('maxUsers', activeUserCount);

  const handleAddRole = (e: React.FormEvent) => {
    e.preventDefault();
    const code = newRole.code.trim().toLowerCase().replace(/\s+/g, '_');
    if (!code || !newRole.nameEn.trim()) {
      notify('error', i18n.t('ui.roleCodeAndNameAreRequired'));
      return;
    }
    if (!/^[a-z][a-z0-9_]*$/.test(code)) {
      notify('error', i18n.t('ui.roleCodeMustStartWithALetterAndUseOnlyLowerc61babe'));
      return;
    }
    if (db.roles.some((r) => r.code === code && (r.organizationId === null || r.organizationId === currentOrg.id))) {
      notify('error', i18n.t('ui.duplicateRoleCode', { code }));
      return;
    }
    const role: RoleDefinition = {
      id: uid('role'),
      organizationId: currentOrg.id,
      code,
      nameEn: newRole.nameEn.trim(),
      nameMr: newRole.nameMr.trim() || newRole.nameEn.trim(),
      description: newRole.description,
      level: 'organization',
      isSystem: false,
      permissions: [{ resource: newRole.resource, actions: newRole.actions, scope: newRole.scope, canExport: newRole.actions.includes('export') }],
    };
    if (!guardedMutateDb('users_roles', 'create', (prev) => ({ ...prev, roles: [...prev.roles, role] }), { action: 'CUSTOM_ROLE_CREATED', resource: 'users_roles', entityId: role.id, details: `Created custom role ${role.nameEn}` })) return;
    notify('success', i18n.t('ui.customRoleCreated'));
    setRoleModal(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.usersRoles')}
        subtitle={i18n.t('ui.rbacPlanUsage', { current: userLimit.current, max: userLimit.max })}
        actions={<Button size="sm" onClick={() => setRoleModal(true)}><Plus className="w-3.5 h-3.5" /> {i18n.t('ui.createCustomRole')}</Button>}
      />
      {!userLimit.allowed && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
          Plan user limit reached ({userLimit.current}/{userLimit.max}). New users cannot be added to
          this organization until the plan is upgraded or a user is deactivated. Existing users keep
          working.
        </div>
      )}
      <Tabs activeId={tab} onChange={setTab} tabs={[{ id: 'roles', label: i18n.t('ui.rolesPermissionRules'), count: orgRoles.length }, { id: 'users', label: i18n.t('ui.organizationUsers'), count: orgMemberships.length }]} />

      {tab === 'roles' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {orgRoles.map((r) => (
            <Card key={r.id} title={language === 'mr' ? r.nameMr : r.nameEn} subtitle={r.description} action={<Badge tone={r.isSystem ? 'navy' : 'blue'}>{r.isSystem ? 'System' : 'Custom'}</Badge>}>
              <div className="space-y-1.5 text-xs max-h-52 overflow-y-auto">
                {r.permissions.map((p, idx) => (
                  <div key={idx} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-surface-muted border border-surface-border">
                    <span className="font-semibold text-navy-900">{p.resource}</span>
                    <div className="flex flex-wrap gap-1">
                      <Badge tone="navy">{p.scope}</Badge>
                      {p.actions.map((a) => <Badge key={a} tone="slate">{a}</Badge>)}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">{i18n.t('ui.user')}</th><th className="px-3 py-2">{i18n.t('ui.email')}</th><th className="px-3 py-2">{i18n.t('ui.roles')}</th><th className="px-3 py-2">{i18n.t('ui.scopeAssignments')}</th><th className="px-3 py-2">{i18n.t('app.status')}</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {orgMemberships.map((m) => {
                  const u = db.users.find((x) => x.id === m.userId);
                  if (!u) return null;
                  return (
                    <tr key={m.id}>
                      <td className="px-3 py-2.5 font-semibold text-navy-900">{u.name}</td>
                      <td className="px-3 py-2.5">{u.email}</td>
                      <td className="px-3 py-2.5">{m.roleCodes.map((rc) => <Badge key={rc} tone="navy">{rc}</Badge>)}</td>
                      <td className="px-3 py-2.5 text-slate-500">
                        {m.assignedShgIds.length > 0 ? `SHGs: ${m.assignedShgIds.join(', ')}` : m.assignedClusterIds.length > 0 ? `Clusters: ${m.assignedClusterIds.join(', ')}` : 'Whole Org'}
                      </td>
                      <td className="px-3 py-2.5"><StatusBadge status={m.active ? 'active' : 'inactive'} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={roleModal} onClose={() => setRoleModal(false)} title={i18n.t('ui.createCustomRole')}>
        <form onSubmit={handleAddRole} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.roleCode')} required><input className={inputCls} value={newRole.code} onChange={(e) => setNewRole({ ...newRole, code: e.target.value })} placeholder="field_officer" required /></FormField>
            <FormField label={i18n.t('ui.dataScope')}>
              <select className={inputCls} value={newRole.scope} onChange={(e) => setNewRole({ ...newRole, scope: e.target.value as 'organization' | 'cluster' | 'shg' })}>
                <option value="organization">{i18n.t('ui.organization')}</option>
                <option value="cluster">{i18n.t('ui.assignedCluster')}</option>
                <option value="shg">{i18n.t('ui.assignedShg')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.nameEn')} required><input className={inputCls} value={newRole.nameEn} onChange={(e) => setNewRole({ ...newRole, nameEn: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.nameMr')}><input className={inputCls} value={newRole.nameMr} onChange={(e) => setNewRole({ ...newRole, nameMr: e.target.value })} /></FormField>
          </div>
          <FormField label={i18n.t('ui.description')}><input className={inputCls} value={newRole.description} onChange={(e) => setNewRole({ ...newRole, description: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setRoleModal(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};

// ============================================================
// 3. Customization Engine (Custom Fields & Workflow Builder)
// ============================================================
export const CustomizationPage: React.FC = () => {
  const { db, currentOrg, can, hasFeature, checkLimit, mutateDb, guardedMutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const perm = can('customization', 'view');
  const [tab, setTab] = useState('fields');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ entityType: 'member' as CustomFieldEntity, key: '', labelEn: '', labelMr: '', fieldType: 'text' as CustomFieldType, required: false, optionsText: '' });

  if (!currentOrg || !perm.allowed) return <AccessRestricted reason={perm.reason} />;
  if (!hasFeature('customFields')) {
    return <AccessRestricted reason={i18n.t('ui.customFieldsRequireBasicPlanOrHigherUpgradeS637c9e')}/>;
  }

  const fields = db.customFields.filter((f) => f.organizationId === currentOrg.id);
  const workflows = db.workflows.filter((w) => w.organizationId === currentOrg.id);
  const fieldLimit = checkLimit('maxCustomFields', fields.length);
  const workflowsEntitled = hasFeature('customWorkflows');

  const handleAddField = (e: React.FormEvent) => {
    e.preventDefault();
    const key = form.key.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (!key || !form.labelEn.trim()) {
      notify('error', i18n.t('ui.fieldKeyAndEnglishLabelAreRequired'));
      return;
    }
    if (fields.some((f) => f.entityType === form.entityType && f.key === key)) {
      notify('error', i18n.t('ui.duplicateFieldKey', { key, entity: i18n.t(`enums.${form.entityType}`, form.entityType) }));
      return;
    }
    if (form.fieldType === 'dropdown' && !form.optionsText.split(',').some((o) => o.trim())) {
      notify('error', i18n.t('ui.dropdownFieldsNeedAtLeastOneOption'));
      return;
    }
    if (!fieldLimit.allowed) {
      notify('error', i18n.t('ui.planFieldLimit', { current: fieldLimit.current, max: fieldLimit.max }));
      return;
    }
    const cf: CustomFieldDefinition = {
      id: uid('cf'),
      organizationId: currentOrg.id,
      entityType: form.entityType,
      section: 'Custom',
      key,
      labelEn: form.labelEn.trim(),
      labelMr: form.labelMr.trim() || form.labelEn.trim(),
      fieldType: form.fieldType,
      required: form.required,
      options: form.fieldType === 'dropdown' ? form.optionsText.split(',').map((s) => s.trim()).filter(Boolean).map((v) => ({ value: v.toLowerCase(), labelEn: v, labelMr: v })) : undefined,
      visibleToRoles: [],
      editableByRoles: [],
      sortOrder: fields.length + 1,
      hasReferencedRecords: false,
      active: true,
    };
    if (!guardedMutateDb('customization', 'create', (prev) => ({ ...prev, customFields: [...prev.customFields, cf] }), { action: 'CUSTOM_FIELD_CREATED', resource: 'customization', entityId: cf.id, details: `Added custom field "${cf.labelEn}" on ${cf.entityType}` })) return;
    notify('success', i18n.t('ui.customFieldAddedItWillNowAppearInsideEntityForms'));
    setOpen(false);
    setForm({ entityType: 'member', key: '', labelEn: '', labelMr: '', fieldType: 'text', required: false, optionsText: '' });
  };

  const deleteField = (cf: CustomFieldDefinition) => {
    if (cf.hasReferencedRecords) {
      notify('error', i18n.t('ui.cannotDeleteAFieldReferencedByExistingRecorda18716'));
      return;
    }
    if (!guardedMutateDb('customization', 'delete', (prev) => ({ ...prev, customFields: prev.customFields.filter((f) => f.id !== cf.id) }), { action: 'CUSTOM_FIELD_DELETED', resource: 'customization', entityId: cf.id, details: `Removed custom field ${cf.key}` })) return;
    notify('info', i18n.t('ui.customFieldRemoved'));
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.customization')}
        subtitle={i18n.t('ui.configureBilingualEnMrCustomFieldsDynamicForeed741')} actions={<Button size="sm" disabled={!fieldLimit.allowed} onClick={() => setOpen(true)}><Plus className="w-3.5 h-3.5" /> Add Custom Field ({fieldLimit.current}/{fieldLimit.max})</Button>}
      />
      <Tabs activeId={tab} onChange={setTab} tabs={[{ id: 'fields', label: i18n.t('ui.customFieldsEngine'), count: fields.length }, { id: 'workflows', label: i18n.t('ui.workflowBuilder'), count: workflows.length }]} />

      {tab === 'workflows' && !workflowsEntitled ? (
        <AccessRestricted reason={i18n.t('ui.customWorkflowsAreNotIncludedInYourCurrentPl16dbc2')}/>
      ) : tab === 'fields' ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">{i18n.t('ui.entity')}</th><th className="px-3 py-2">{i18n.t('ui.key')}</th><th className="px-3 py-2">{i18n.t('ui.labelEnMr')}</th><th className="px-3 py-2">{i18n.t('ui.type')}</th><th className="px-3 py-2">{i18n.t('ui.referenced')}</th><th className="px-3 py-2 text-right">{i18n.t('app.actions')}</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {fields.map((f) => (
                  <tr key={f.id}>
                    <td className="px-3 py-2.5"><Badge tone="navy">{f.entityType}</Badge></td>
                    <td className="px-3 py-2.5 font-mono">{f.key}</td>
                    <td className="px-3 py-2.5"><p className="font-medium text-navy-900">{f.labelEn}</p><p className="text-[11px] text-slate-500">{f.labelMr}</p></td>
                    <td className="px-3 py-2.5">{f.fieldType}</td>
                    <td className="px-3 py-2.5">{f.hasReferencedRecords ? <Badge tone="amber">{i18n.t('ui.protected')}</Badge> : <Badge tone="slate">{i18n.t('app.no')}</Badge>}</td>
                    <td className="px-3 py-2.5 text-right"><Button size="sm" variant="ghost" onClick={() => deleteField(f)}><Trash2 className="w-3.5 h-3.5 text-rose-600" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {workflows.map((wf) => (
            <Card key={wf.id} title={language === 'mr' ? wf.nameMr : wf.nameEn} subtitle={i18n.t('ui.entityColon', { entity: i18n.t(`enums.${wf.entityType}`, wf.entityType) })} action={<Badge tone={wf.preventSelfApproval ? 'green' : 'slate'}>{wf.preventSelfApproval ? i18n.t('ui.noSelfApproval') : i18n.t('ui.standard')}</Badge>}>
              <div className="space-y-2">
                {wf.steps.map((s) => (
                  <div key={s.order} className="p-2.5 rounded-lg bg-surface-muted border border-surface-border flex items-center justify-between text-xs">
                    <span><strong>{i18n.t('ui.stepOrder', { order: s.order })}</strong> {language === 'mr' ? s.nameMr : s.nameEn}</span>
                    <Badge tone="navy">{s.approverRoleCode}</Badge>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={i18n.t('ui.addCustomFieldEn')}>
        <form onSubmit={handleAddField} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.entity')}>
              <select className={inputCls} value={form.entityType} onChange={(e) => setForm({ ...form, entityType: e.target.value as CustomFieldEntity })}>
                <option value="member">{i18n.t('ui.member')}</option>
                <option value="shg">{i18n.t('ui.shg')}</option>
                <option value="cluster">{i18n.t('ui.cluster')}</option>
                <option value="loan">{i18n.t('ui.loan')}</option>
                <option value="transaction">{i18n.t('ui.transaction')}</option>
                <option value="expense">{i18n.t('finance.expense')}</option>
                <option value="fixed_deposit">{i18n.t('ui.fixedDeposit')}</option>
                <option value="organization">{i18n.t('ui.organization')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.fieldType')}>
              <select className={inputCls} value={form.fieldType} onChange={(e) => setForm({ ...form, fieldType: e.target.value as CustomFieldType })}>
                <option value="text">{i18n.t('ui.text')}</option>
                <option value="textarea">{i18n.t('ui.textarea')}</option>
                <option value="number">{i18n.t('ui.number')}</option>
                <option value="decimal">{i18n.t('ui.decimal')}</option>
                <option value="date">{i18n.t('app.date')}</option>
                <option value="dropdown">{i18n.t('ui.dropdown')}</option>
                <option value="checkbox">{i18n.t('ui.checkbox')}</option>
                <option value="email">{i18n.t('ui.email')}</option>
                <option value="mobile">{i18n.t('ui.mobile')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.fieldKey')} required><input className={inputCls} value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} placeholder="ration_card_type" required /></FormField>
            <FormField label={i18n.t('ui.labelEnglish')} required><input className={inputCls} value={form.labelEn} onChange={(e) => setForm({ ...form, labelEn: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.labelMarathi')}><input className={inputCls} value={form.labelMr} onChange={(e) => setForm({ ...form, labelMr: e.target.value })} /></FormField>
          </div>
          {form.fieldType === 'dropdown' && (
            <FormField label={i18n.t('ui.dropdownOptionsCommaSeparated')}>
              <input className={inputCls} value={form.optionsText} onChange={(e) => setForm({ ...form, optionsText: e.target.value })} placeholder="BPL, APL, Antyodaya" />
            </FormField>
          )}
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.required} onChange={(e) => setForm({ ...form, required: e.target.checked })} /> {i18n.t('ui.requiredField')}</label>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setOpen(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};

// ============================================================
// 4. Audit Logs
// ============================================================
export const AuditLogsPage: React.FC = () => {
  const { db, currentOrg, isPlatformMode, can, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('audit_logs', 'view');

  if (!viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const logs = isPlatformMode
    ? db.auditLogs
    : db.auditLogs.filter((l) => l.organizationId === currentOrg?.id);

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.auditLogs')} subtitle={i18n.t('ui.immutableChronologicalLogOfAdministrativeRbab3d69a')}/>
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">{i18n.t('ui.timestamp')}</th><th className="px-3 py-2">{i18n.t('ui.actor')}</th><th className="px-3 py-2">{i18n.t('ui.action')}</th><th className="px-3 py-2">{i18n.t('ui.resource')}</th><th className="px-3 py-2">{i18n.t('ui.details')}</th><th className="px-3 py-2">{i18n.t('ui.severity')}</th></tr></thead>
            <tbody className="divide-y divide-surface-border">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 whitespace-nowrap text-slate-500">{formatDateTime(l.timestamp, language)}</td>
                  <td className="px-3 py-2"><p className="font-medium text-navy-900">{l.actorName}</p><p className="text-[10px] text-slate-400">{l.actorRole}</p></td>
                  <td className="px-3 py-2 font-mono text-[11px]">{l.action}</td>
                  <td className="px-3 py-2">{l.resource}</td>
                  <td className="px-3 py-2 max-w-[340px]">{l.details}</td>
                  <td className="px-3 py-2"><Badge tone={l.severity === 'security' ? 'red' : l.severity === 'warning' ? 'amber' : 'slate'}>{l.severity}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

// ============================================================
// 5. Organization System Settings
// ============================================================
export const SettingsPage: React.FC = () => {
  const { db, currentOrg, currentUser, can, mutateDb, guardedMutateDb, notify, canManageDataSafety, exportBackup, restoreBackup, resetDemoData, saveStatus } = useApp();
  const { t } = useTranslation();
  const perm = can('settings', 'edit');
  const backupFileRef = useRef<HTMLInputElement>(null);
  const [restorePreview, setRestorePreview] = useState<BackupPreview | null>(null);
  const [restoreData, setRestoreData] = useState<DatabaseState | null>(null);
  const [restoreErrors, setRestoreErrors] = useState<string[]>([]);
  const [form, setForm] = useState(() =>
    currentOrg
      ? {
          makerCheckerEnabled: currentOrg.makerCheckerEnabled,
          memberPortalEnabled: currentOrg.memberPortalEnabled,
          allowNegativeSavings: Boolean(currentOrg.allowNegativeSavings),
          financialYearStartMonth: currentOrg.financialYearStartMonth || 4,
          defaultInterestRateAnnual: currentOrg.defaultInterestRateAnnual,
          interestCalculationMethod: currentOrg.interestCalculationMethod,
          monthlySavingsTarget: currentOrg.monthlySavingsTargetPaise / 100,
          idConfig: getOrgIdConfig(currentOrg),
        }
      : null
  );

  useEffect(() => {
    if (currentOrg) {
      setForm({
        makerCheckerEnabled: currentOrg.makerCheckerEnabled,
        memberPortalEnabled: currentOrg.memberPortalEnabled,
        allowNegativeSavings: Boolean(currentOrg.allowNegativeSavings),
        financialYearStartMonth: currentOrg.financialYearStartMonth || 4,
        defaultInterestRateAnnual: currentOrg.defaultInterestRateAnnual,
        interestCalculationMethod: currentOrg.interestCalculationMethod,
        monthlySavingsTarget: currentOrg.monthlySavingsTargetPaise / 100,
        idConfig: getOrgIdConfig(currentOrg),
      });
    }
  }, [currentOrg]);

  if (!currentOrg || !form) return <AccessRestricted />;

  const periods = (db.financialPeriods || []).filter((p) => p.organizationId === currentOrg.id);
  const previewCluster = `${form.idConfig.clusterPrefix}${String(form.idConfig.clusterStartSeq).padStart(2, '0')}`;
  const previewShg =
    form.idConfig.shgFormat === 'PREFIX_SEQ'
      ? `${previewCluster}${form.idConfig.separator}S001`
      : `${previewCluster}${form.idConfig.separator}${'JIJA'.slice(0, form.idConfig.shgAlphaLength)}`;
  const previewMember = `${previewShg}${form.idConfig.separator}${form.idConfig.memberPrefix}${'1'.padStart(form.idConfig.memberPadding, '0')}`;

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader title={t('nav.settings')} subtitle={i18n.t('ui.configureFinancialDefaultsIdGenerationRulesFa47b85')}/>

      <Card title={i18n.t('ui.financialPortalDefaults')}>
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-3 rounded-lg bg-navy-50 border border-navy-200 text-xs text-navy-900">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{i18n.t('ui.changesOnlyAffect')} <strong>{currentOrg.nameEn}</strong>. Other tenant organizations remain unaffected.</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
            <label className="flex items-center gap-2.5">
              <input type="checkbox" disabled={!perm.allowed} checked={form.makerCheckerEnabled} onChange={(e) => setForm({ ...form, makerCheckerEnabled: e.target.checked })} />
              <span>{i18n.t('ui.enableMakerCheckerWorkflowPreventSelfApproval')}</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" disabled={!perm.allowed} checked={form.memberPortalEnabled} onChange={(e) => setForm({ ...form, memberPortalEnabled: e.target.checked })} />
              <span>{i18n.t('ui.enableMemberSelfServicePortalMember')}</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" disabled={!perm.allowed} checked={form.allowNegativeSavings} onChange={(e) => setForm({ ...form, allowNegativeSavings: e.target.checked })} />
              <span>{i18n.t('ui.permitNegativeSavingsBalancesOnWithdrawals')}</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
            <FormField label={i18n.t('ui.defaultLoanInterestPA')}>
              <input type="number" step="0.5" disabled={!perm.allowed} className={inputCls} value={form.defaultInterestRateAnnual} onChange={(e) => setForm({ ...form, defaultInterestRateAnnual: Number(e.target.value) })} />
            </FormField>
            <FormField label={i18n.t('ui.interestMethod')}>
              <select disabled={!perm.allowed} className={inputCls} value={form.interestCalculationMethod} onChange={(e) => setForm({ ...form, interestCalculationMethod: e.target.value as 'reducing_balance' | 'flat_rate' })}>
                <option value="reducing_balance">{i18n.t('finance.reducingBalance')}</option>
                <option value="flat_rate">{i18n.t('finance.flatRate')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.monthlySavingsTarget')}>
              <input type="number" disabled={!perm.allowed} className={inputCls} value={form.monthlySavingsTarget} onChange={(e) => setForm({ ...form, monthlySavingsTarget: Number(e.target.value) })} />
            </FormField>
            <FormField label={i18n.t('ui.fyStartMonth')}>
              <select disabled={!perm.allowed} className={inputCls} value={form.financialYearStartMonth} onChange={(e) => setForm({ ...form, financialYearStartMonth: Number(e.target.value) })}>
                <option value={4}>{i18n.t('ui.aprilAprMar')}</option>
                <option value={1}>{i18n.t('ui.januaryJanDec')}</option>
              </select>
            </FormField>
          </div>
        </div>
      </Card>

      <Card title={i18n.t('ui.idGenerationEngineConfiguration')} subtitle={i18n.t('ui.controlsAutomaticUniqueCodeGenerationForClus50a675')}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <FormField label={i18n.t('ui.clusterPrefix')}>
            <input disabled={!perm.allowed} className={inputCls} value={form.idConfig.clusterPrefix} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, clusterPrefix: e.target.value.toUpperCase() } })} />
          </FormField>
          <FormField label={i18n.t('ui.clusterStartSeq')}>
            <input type="number" min={1} disabled={!perm.allowed} className={inputCls} value={form.idConfig.clusterStartSeq} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, clusterStartSeq: Number(e.target.value) || 1 } })} />
          </FormField>
          <FormField label={i18n.t('ui.separator')}>
            <input disabled={!perm.allowed} maxLength={2} className={inputCls} value={form.idConfig.separator} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, separator: e.target.value || '-' } })} />
          </FormField>
          <FormField label={i18n.t('ui.shgFormat')}>
            <select disabled={!perm.allowed} className={inputCls} value={form.idConfig.shgFormat} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, shgFormat: e.target.value as 'CLUSTER_ALPHA' | 'PREFIX_SEQ' } })}>
              <option value="CLUSTER_ALPHA">{i18n.t('ui.clusterNameAlphaMh2701Jija')}</option>
              <option value="PREFIX_SEQ">{i18n.t('ui.clusterSequenceMh2701S001')}</option>
            </select>
          </FormField>
          <FormField label={i18n.t('ui.shgAlphaLength')}>
            <input type="number" min={2} max={6} disabled={!perm.allowed} className={inputCls} value={form.idConfig.shgAlphaLength} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, shgAlphaLength: Number(e.target.value) || 4 } })} />
          </FormField>
          <FormField label={i18n.t('ui.memberPrefixPadding')}>
            <div className="flex gap-2">
              <input disabled={!perm.allowed} className={inputCls} value={form.idConfig.memberPrefix} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, memberPrefix: e.target.value.toUpperCase() } })} />
              <input type="number" min={2} max={5} disabled={!perm.allowed} className={inputCls} value={form.idConfig.memberPadding} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, memberPadding: Number(e.target.value) || 3 } })} />
            </div>
          </FormField>
        </div>

        <div className="mt-3 p-3 rounded-lg bg-surface-muted border border-surface-border text-xs flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-slate-500 mr-2">{i18n.t('ui.livePreview')}</span>
            <Badge tone="navy">{previewCluster}</Badge> → <Badge tone="blue">{previewShg}</Badge> → <Badge tone="green">{previewMember}</Badge>
          </div>
          {perm.allowed && (
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => setForm({ ...form, idConfig: DEFAULT_ID_CONFIG })}
            >{i18n.t('ui.resetFormat')} </Button>
          )}
        </div>

        {perm.allowed && (
          <div className="flex justify-end pt-4">
            <Button
              onClick={() => {
                const rateError = validatePercentRange(form.defaultInterestRateAnnual, i18n.t('ui.labelDefaultLoanInterestRate'), 0, 60);
                if (rateError) { notify('error', rateError); return; }
                const targetError = validateNonNegativeAmount(form.monthlySavingsTarget, i18n.t('ui.labelMonthlySavingsTarget'));
                if (targetError) { notify('error', targetError); return; }
                const seq = parseNumericInput(form.idConfig.clusterStartSeq);
                const alphaLen = parseNumericInput(form.idConfig.shgAlphaLength);
                const padding = parseNumericInput(form.idConfig.memberPadding);
                if (!form.idConfig.clusterPrefix.trim() || seq === null || !Number.isInteger(seq) || seq < 1) {
                  notify('error', i18n.t('ui.clusterPrefixIsRequiredAndStartSequenceMustB265c82'));
                  return;
                }
                if (alphaLen === null || alphaLen < 2 || alphaLen > 6 || padding === null || padding < 2 || padding > 5) {
                  notify('error', i18n.t('ui.shgAlphaLengthMustBe26AndMemberPaddingMustBe25'));
                  return;
                }
                const savedSettings = guardedMutateDb(
                  'settings',
                  'edit',
                  (prev) => ({
                    ...prev,
                    organizations: prev.organizations.map((o) =>
                      o.id === currentOrg.id
                        ? {
                            ...o,
                            makerCheckerEnabled: form.makerCheckerEnabled,
                            memberPortalEnabled: form.memberPortalEnabled,
                            allowNegativeSavings: form.allowNegativeSavings,
                            financialYearStartMonth: form.financialYearStartMonth,
                            defaultInterestRateAnnual: form.defaultInterestRateAnnual,
                            interestCalculationMethod: form.interestCalculationMethod,
                            monthlySavingsTargetPaise: Math.round(form.monthlySavingsTarget * 100),
                            idConfig: form.idConfig,
                          }
                        : o
                    ),
                  }),
                  { action: 'ORG_SETTINGS_UPDATED', resource: 'settings', entityId: currentOrg.id, details: 'Updated financial, ID format & portal configuration' }
                );
                if (savedSettings) notify('success', i18n.t('ui.organizationSettingsUpdated'));
              }}
            >
              {t('app.save')}
            </Button>
          </div>
        )}
      </Card>

      <Card title={i18n.t('ui.financialPeriodsPeriodLockControl')} subtitle={i18n.t('ui.postingIntoClosedFinancialPeriodsIsBlockedUn17a989')}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
              <tr><th className="px-3 py-2">{i18n.t('ui.code')}</th><th className="px-3 py-2">{i18n.t('ui.period')}</th><th className="px-3 py-2">{i18n.t('ui.dateRange')}</th><th className="px-3 py-2">{i18n.t('app.status')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.action')}</th></tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {periods.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2.5 font-mono font-semibold">{p.code}</td>
                  <td className="px-3 py-2.5">{p.nameEn}</td>
                  <td className="px-3 py-2.5">{p.startDate} → {p.endDate}</td>
                  <td className="px-3 py-2.5"><Badge tone={p.status === 'open' ? 'green' : 'slate'}>{p.status.toUpperCase()}</Badge></td>
                  <td className="px-3 py-2.5 text-right">
                    {perm.allowed && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const nextStatus = p.status === 'open' ? 'closed' : 'open';
                          const savedPeriod = guardedMutateDb(
                            'settings',
                            'edit',
                            (prev) => ({
                              ...prev,
                              financialPeriods: prev.financialPeriods.map((fp) =>
                                fp.id === p.id ? { ...fp, status: nextStatus, closedAt: nextStatus === 'closed' ? new Date().toISOString() : undefined, closedByName: currentUser?.name } : fp
                              ),
                            }),
                            { action: `PERIOD_${nextStatus.toUpperCase()}`, resource: 'settings', entityId: p.id, details: `Marked financial period ${p.code} as ${nextStatus}`, severity: 'warning' }
                          );
                          if (savedPeriod) notify('info', i18n.t('ui.periodNowStatus', { code: p.code, status: i18n.t(`status.${nextStatus}`, nextStatus) }));
                        }}
                      >
                        {p.status === 'open' ? <><Lock className="w-3 h-3" /> {i18n.t('ui.closePeriod')}</> : <><Unlock className="w-3 h-3" /> {i18n.t('ui.reopen')}</>}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={t('dataSafety.title')} subtitle={t('dataSafety.subtitle')}>
        {!canManageDataSafety ? (
          <p className="text-xs text-slate-600 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" /> {t('dataSafety.adminOnly')}
          </p>
        ) : (
          <div className="space-y-3">
            {!saveStatus.ok && (
              <p className="text-xs text-rose-800 bg-rose-50 border border-rose-100 rounded-lg px-3 py-2">{saveStatus.error}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => exportBackup()}>
                <Download className="w-3.5 h-3.5" /> {t('dataSafety.exportBackup')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => backupFileRef.current?.click()}>
                <Upload className="w-3.5 h-3.5" /> {t('dataSafety.importBackup')}
              </Button>
              <input
                ref={backupFileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  setRestorePreview(null);
                  setRestoreData(null);
                  setRestoreErrors([]);
                  if (!file) return;
                  const result = parseBackupText(await file.text());
                  if (!result.ok) {
                    setRestoreErrors(result.errors);
                    notify('error', `${t('dataSafety.invalidFile')}: ${result.errors[0]}`);
                    return;
                  }
                  setRestorePreview(result.preview);
                  setRestoreData(result.data);
                }}
              />
            </div>
            {restoreErrors.length > 0 && (
              <ul className="text-xs text-rose-800 bg-rose-50 border border-rose-100 rounded-lg px-3 py-2 space-y-1">
                {restoreErrors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            )}
            {restorePreview && restoreData && (
              <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-3 space-y-1.5">
                <p className="font-semibold text-slate-800">{t('dataSafety.importPreviewTitle')}</p>
                <p>{t('dataSafety.exportedAt')}: {restorePreview.exportedAt || '—'}{restorePreview.exportedBy ? ` · ${t('dataSafety.exportedBy')}: ${restorePreview.exportedBy}` : ''}</p>
                <p>{t('dataSafety.schemaVersion')}: {restorePreview.schemaVersion}{restorePreview.willMigrate ? ` — ${t('dataSafety.willMigrate')}` : ''}</p>
                <p>
                  {t('dataSafety.organizations')}: {restorePreview.organizations.map((o) => o.nameEn).join(', ')} ·{' '}
                  {t('dataSafety.members')}: {restorePreview.counts.members} · {t('dataSafety.records')}: {restorePreview.counts.totalRecords}
                </p>
                <p className="text-amber-800">{t('dataSafety.confirmRestoreWarning')}</p>
                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      const result = restoreBackup(restoreData);
                      if (result.ok) {
                        setRestorePreview(null);
                        setRestoreData(null);
                      }
                    }}
                  >
                    {t('dataSafety.confirmRestore')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setRestorePreview(null);
                      setRestoreData(null);
                    }}
                  >
                    {t('dataSafety.cancel')}
                  </Button>
                </div>
              </div>
            )}
            <div className="border-t border-surface-border pt-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600 max-w-md">{t('dataSafety.resetDemoWarning')}</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  if (window.confirm(t('dataSafety.resetDemoWarning'))) resetDemoData();
                }}
              >
                <Trash2 className="w-3.5 h-3.5" /> {t('dataSafety.resetDemo')}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};
