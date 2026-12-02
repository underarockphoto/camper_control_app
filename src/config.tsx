import pkg from '../package.json'
export const appConfig:any = {
    name:'Camper Control',
    version:pkg.version
}
export type AppConfig = typeof appConfig