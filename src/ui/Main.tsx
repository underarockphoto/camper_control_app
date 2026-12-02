import { TopBar } from "./TopBar"
import { HeaterCard } from "./HeaterCard"
import { EcoCard } from "./EcoCard"
import { hhmm } from "../core/derive"
export const Main = (props:any)=>{
    const {setView,demo,last} = props
    return(
<main className="app">
          <TopBar onSettings={() => setView('settings')} />
          <HeaterCard />
          <EcoCard />
          <footer className="foot">
            <span>{demo ? 'Demo mode — simulated devices' : navigator.bluetooth ? 'Bluetooth ready' : 'No Bluetooth here — open in Bluefy'}</span>
            <span>{last ? 'Updated ' + hhmm(new Date(last)) : ''}</span>
          </footer>
        </main>
    )
  }