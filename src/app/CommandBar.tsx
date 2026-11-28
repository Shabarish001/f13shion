// The command bar along the bottom of the app. Owned by the Brief subchat; the UI lives in src/brief/.
// submitText(text) is the one send handler; the Phase 3 edit loop routes through it.
export { BriefBar as CommandBar } from "../brief/BriefBar";
export { submitText } from "../brief/submit";
