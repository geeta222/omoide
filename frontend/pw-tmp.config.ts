import base from './playwright.config'
const web = (base.webServer as { command: string }[])
web[1] = { ...web[1], command: `${web[1].command} --bypass-lock` }
export default base
