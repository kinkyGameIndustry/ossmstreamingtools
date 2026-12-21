// Timers of a worker keep their pace when the control panel is a background tab.
onmessage = ({ data: { id, ms } }) => setTimeout(() => postMessage(id), ms);
