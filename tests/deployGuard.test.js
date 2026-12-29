import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { orgKind, productionPhraseMatches, canQuickDeploy, QUICK_DEPLOY_MAX_AGE_MS } from "../extension/lib/deployGuard.js";
import { compareWithTarget, targetCompareSummary, backupPackageTypes, sameFiles } from "../extension/lib/targetCompare.js";
import { quickDeployBody, parseQuickDeployId } from "../extension/lib/packageXml.js";
import { mergeSettings } from "../extension/lib/storage.js";
import { encodeUtf8Base64 } from "../extension/lib/files.js";

const file = (path, text) => ({ path, base64: encodeUtf8Base64(text) });

describe("production guard", () => {
  it("does not trust the word sandbox in a production org's name", () => {
    assert.equal(orgKind({ label: "Sandbox Toys (prod)", isSandbox: false, instanceUrl: "https://toys.my.salesforce.com" }), "Production");
    assert.equal(orgKind({ label: "Acme (sandbox)", isSandbox: true }), "Sandbox");
    assert.equal(orgKind({ instanceUrl: "https://x.scratch.my.salesforce.com", isSandbox: true }), "Scratch");
    assert.equal(orgKind(null), "");
  });

  it("needs the whole org name, ignoring case and extra spaces", () => {
    const org = { name: "Acme Corp" };
    assert.equal(productionPhraseMatches(org, " acme  corp "), true);
    assert.equal(productionPhraseMatches(org, "acme"), false);
    assert.equal(productionPhraseMatches(org, ""), false);
    assert.equal(productionPhraseMatches({}, ""), false);
  });
});

describe("quick deploy", () => {
  const now = 1_800_000_000_000;
  const good = { ok: true, validationId: "0Af1", testsCompleted: "3", testErrors: "0", at: now - 1000 };

  it("is offered only for a recent validation whose tests ran and passed", () => {
    assert.equal(canQuickDeploy(good, now), true);
    assert.equal(canQuickDeploy({ ...good, testsCompleted: "0" }, now), false);
    assert.equal(canQuickDeploy({ ...good, testErrors: "1" }, now), false);
    assert.equal(canQuickDeploy({ ...good, refused: true }, now), false);
    assert.equal(canQuickDeploy({ ...good, at: now - QUICK_DEPLOY_MAX_AGE_MS }, now), false);
    assert.equal(canQuickDeploy(null, now), false);
  });

  it("builds the request and reads the new deploy id", () => {
    assert.match(quickDeployBody("0Af<1"), /<urn:validationId>0Af&lt;1<\/urn:validationId>/);
    assert.equal(parseQuickDeployId("<deployRecentValidationResponse><result>0Af2</result></deployRecentValidationResponse>"), "0Af2");
  });
});

describe("compare with the To org", () => {
  it("counts files and ignores package.xml", () => {
    const { counts } = compareWithTarget(
      [file("package.xml", "a"), file("classes/A.cls", "new"), file("classes/B.cls", "same"), file("classes/C.cls", "c")],
      [file("package.xml", "b"), file("classes/A.cls", "old"), file("classes/B.cls", "same")]
    );
    assert.deepEqual(counts, { changed: 1, onlyLeft: 1, onlyRight: 0, same: 1 });
    assert.equal(targetCompareSummary(counts), "Files: 1 will change · 1 new in To · 1 identical");
  });

  it("backs up only members the To org has", () => {
    const types = [
      { name: "ApexClass", members: ["A", "New"] },
      { name: "LightningComponentBundle", members: ["card", "newCard"] },
      { name: "CustomField", members: ["Account.Old__c", "Account.New__c", "Gone__c.X__c"] },
      { name: "CustomLabel", members: ["Hello", "Fresh"] }
    ];
    const files = [
      file("classes/A.cls", "x"),
      file("lwc/card/card.js", "x"),
      file("objects/Account.object", "<fields><fullName>Old__c</fullName></fields>"),
      file("labels/CustomLabels.labels", "<labels><fullName>Hello</fullName></labels>")
    ];
    const got = Object.fromEntries(backupPackageTypes(types, files).map((t) => [t.name, t.members]));
    assert.deepEqual(got, {
      ApexClass: ["A"],
      LightningComponentBundle: ["card"],
      CustomField: ["Account.Old__c"],
      CustomLabel: ["Hello"]
    });
  });

  it("notices any edit, even one that keeps the file length", () => {
    assert.equal(sameFiles([file("a", "one")], [file("a", "one")]), true);
    assert.equal(sameFiles([file("a", "one")], [file("a", "two")]), false);
    assert.equal(sameFiles(undefined, []), false);
  });
});

describe("stored settings", () => {
  it("drops orgs and session ids that older versions saved", () => {
    const merged = mergeSettings({ savedOrgs: [{ id: "1", sid: "secret" }], useGit: true });
    assert.equal("savedOrgs" in merged, false);
    assert.equal(JSON.stringify(merged).includes("secret"), false);
    assert.equal(merged.useGit, true);
  });
});

it("orgs with the same name show and ask for their domain", async () => {
  const { distinguishOrgs } = await import("../extension/lib/salesforce.js");
  const mk = (name, host) => ({ name, label: `${name} (prod)`, isSandbox: false, instanceUrl: `https://${host}.develop.my.salesforce.com` });
  const [a, b, c] = distinguishOrgs([mk("Personal", "orgfarm-1-dev-ed"), mk("Personal", "orgfarm-2-dev-ed"), mk("Acme", "acme")]);
  assert.equal(a.label, "Personal · orgfarm-1-dev-ed (prod)");
  assert.equal(c.label, "Acme (prod)");
  assert.equal(productionPhraseMatches(b, "Personal"), false);
  assert.equal(productionPhraseMatches(b, "orgfarm-2-dev-ed"), true);
});

it("an id OrgFlow made up is fine on this device, but not for the release repo", async () => {
  const { snapshotDetailsItems } = await import("../extension/lib/versions.js");
  assert.deepEqual(snapshotDetailsItems({ jiraKey: "CHANGE-20261229-1" }), []);
  assert.equal(snapshotDetailsItems({ jiraKey: "PROJ-1-V2" }).length, 1);
  assert.equal(snapshotDetailsItems({ jiraKey: "CHANGE-20261229-1", comment: "x", gitEnabled: true }).length, 1);
});
