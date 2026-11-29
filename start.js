// Entry point: checks the prerequisites with friendly messages, then starts server.js.
// Written in plain, old-style JavaScript so that even a too-old Node can print the message.
var major = Number(process.versions.node.split(".")[0]);
if (major < 20) {
  console.error("\n❌ Node.js " + process.versions.node + " is too old. This app needs Node.js 20 or newer.");
  console.error("   Download the LTS version from https://nodejs.org and run `npm start` again.\n");
  process.exit(1);
}
import("./server.js").catch(function (err) {
  if (err && err.code === "ERR_MODULE_NOT_FOUND") {
    console.error("\n❌ A package is missing (" + err.message.split("'")[1] + "). Run `npm install` first, then `npm start`.\n");
  } else {
    console.error("\n❌ Could not start:", err && err.stack ? err.stack : err);
  }
  process.exit(1);
});
