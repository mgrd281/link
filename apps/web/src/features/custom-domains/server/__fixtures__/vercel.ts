/**
 * Answers of Vercel's REST API as its documentation shows them (shortened, made-up names and values), for
 * vercel.test.ts and check.test.ts. Unknown fields stay in: the client must ignore them.
 */
export const projectDomainVerified = {
  name: "www.mila-musik.de",
  apexName: "mila-musik.de",
  projectId: "prj_test",
  redirect: null,
  redirectStatusCode: null,
  gitBranch: null,
  updatedAt: 1765500000000,
  createdAt: 1765500000000,
  verified: true,
};

export const projectDomainUnverified = {
  ...projectDomainVerified,
  verified: false,
  verification: [
    { type: "TXT", domain: "_vercel.mila-musik.de", value: "vc-domain-verify=www.mila-musik.de,0123456789abcdef", reason: "pending_domain_verification" },
    { type: "MX", domain: "mila-musik.de", value: "ignored", reason: "unknown" },
    { type: "TXT", domain: "_vercel.mila-musik.de", value: "x".repeat(300), reason: "too long" },
    { kind: "nonsense" },
  ],
};

export const domainConfigOk = { configuredBy: "CNAME", acceptedChallenges: ["http-01"], misconfigured: false, recommendedCNAME: [{ rank: 1, value: "cname.vercel-dns.com." }] };

export const domainConfigMissing = { configuredBy: null, acceptedChallenges: [], misconfigured: true };

export const domainInUse = { error: { code: "domain_already_in_use", message: "The domain is already in use by another project.", domain: { name: "www.mila-musik.de" } } };

export const missingTxt = { error: { code: "missing_txt_record", message: "Domain _vercel.mila-musik.de is missing required TXT Record" } };
