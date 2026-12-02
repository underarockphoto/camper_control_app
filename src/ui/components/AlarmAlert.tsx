import { hhmm } from "../../core/derive"
import { stopRinging } from "../../core/alarm"
export const AlarmAlert = (props:any)=>{
    const {flash} = props
    return(
<div className={'ring' + (flash ? ' flash' : '')} role="alertdialog" aria-label="Alarm">
          <div className="mono">{hhmm(new Date())}</div>
          <div className="actions">
            <button onClick={() => stopRinging(9)}>Snooze 9 min</button>
            <button onClick={() => stopRinging()}>Dismiss</button>
          </div>
        </div>
    )
  }