import { createRequire } from 'node:module'; const rq = createRequire('/opt/node-tools/node_modules/'); const { chromium } = rq('playwright');
import chr from '@sparticuz/chromium';
export const abre = async () => chromium.launch({ executablePath: await chr.executablePath(), args: chr.args.filter(a => !/headless|single-process/.test(a)), headless: true });
export const url = 'http://localhost:8099/';
export const dorme = t => new Promise(r => setTimeout(r, t));
