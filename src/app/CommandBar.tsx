// The command bar along the bottom of the app. Owned by the Brief subchat; the UI lives in src/brief/.
// submitText(text) is the one send handler: before a design exists it starts one; after that it goes through
// the edit loop's routeText() and starts a new design only when the router says "new-design".
export { BriefBar as CommandBar } from "../brief/BriefBar";
export { submitText } from "../brief/submit";
