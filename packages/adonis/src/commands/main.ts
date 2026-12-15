import { ListLoader } from "@adonisjs/core/ace";
import CheckFlows from "./check_flows.js";
import MakeFlow from "./make_flow.js";

// The loader AdonisJS reads for `commands` in adonisrc.ts.
const loader = new ListLoader([MakeFlow, CheckFlows]);

export const getMetaData = () => loader.getMetaData();
export const getCommand = (...args: Parameters<ListLoader<typeof MakeFlow>["getCommand"]>) => loader.getCommand(...args);
