/** Pages of the docs this site points to. */
export const DOCS = 'https://docs.qrdx.org'
export const docs = {
  home: `${DOCS}/docs`,
  spot: `${DOCS}/docs/guides/spot-trading`,
  perps: `${DOCS}/docs/guides/perpetuals`,
  api: `${DOCS}/docs/build/trade-api`,
  script: `${DOCS}/docs/scripting`,
  scriptFunction: (name: string) => `${DOCS}/docs/scripting/functions#${name}`,
}
