var PaperQuestions;
var PQCore;
var PQAgents;
var PQProcess;
var chromeHandle;

function install() {}
function uninstall() {}

async function startup({ id, version, rootURI }) {
  const registrar = Cc["@mozilla.org/addons/addon-manager-startup;1"].getService(Ci.amIAddonManagerStartup);
  chromeHandle = registrar.registerChrome(Services.io.newURI(rootURI + "manifest.json"), [["content", "paper-questions", "content/"]]);
  Services.scriptloader.loadSubScript(rootURI + "core.js");
  Services.scriptloader.loadSubScript(rootURI + "agents.js");
  Services.scriptloader.loadSubScript(rootURI + "process.js");
  Services.scriptloader.loadSubScript(rootURI + "controller.js");
  await PaperQuestions.init({ id, version, rootURI });
  Zotero.PaperQuestions = PaperQuestions;
  for (const window of Zotero.getMainWindows()) PaperQuestions.addToWindow(window);
}
function onMainWindowLoad({ window }) { PaperQuestions?.addToWindow(window); }
function onMainWindowUnload({ window }) { PaperQuestions?.removeFromWindow(window); }
async function shutdown() {
  if (PaperQuestions) {
    await PaperQuestions.shutdown();
    if (Zotero.PaperQuestions === PaperQuestions) delete Zotero.PaperQuestions;
  }
  chromeHandle?.destruct();
  chromeHandle = null;
  PaperQuestions = undefined;
  PQCore = undefined;
  PQAgents = undefined;
  PQProcess = undefined;
}
