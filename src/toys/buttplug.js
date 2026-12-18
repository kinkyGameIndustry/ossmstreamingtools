// Buttplug v3 over WebSocket. Intiface Central and other v3 servers use the same protocol.
export class ButtplugLink {
  constructor(onError, Socket = globalThis.WebSocket) {
    this.Socket = Socket;
    this.onError = onError;
    this.devices = new Map();
    this.pending = new Map();
    this.nextId = 1;
    this.ready = false;
  }

  async connect(url) {
    this.close();
    const socket = new this.Socket(url);
    this.socket = socket;
    socket.onmessage = ({ data }) => {
      if (this.socket !== socket) return;
      try {
        for (const message of JSON.parse(data)) this.receive(message);
      } catch {
        this.fail('Invalid message from the Buttplug server');
      }
    };
    socket.onclose = () => {
      if (this.socket === socket) this.fail('Buttplug disconnected');
    };
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        if (this.socket === socket) this.close();
        reject(new Error('Could not connect to the Buttplug server'));
      }, 4000);
      socket.onerror = () => {
        clearTimeout(timeout);
        if (this.socket === socket) this.close();
        reject(new Error('Could not connect to the Buttplug server'));
      };
      socket.onopen = async () => {
        // After opening, close must report transport loss to the control room.
        socket.onerror = null;
        clearTimeout(timeout);
        try {
          const info = await this.request('RequestServerInfo', { ClientName: 'OST', MessageVersion: 3 });
          if (this.socket !== socket) throw new Error('Buttplug disconnected');
          if (info.MessageVersion !== 3) throw new Error('The server must support Buttplug v3');
          if (info.MaxPingTime > 0) {
            this.ping = setInterval(() => {
              this.request('Ping').catch(() => this.fail('Buttplug heartbeat failed'));
            }, Math.max(20, Math.floor(info.MaxPingTime / 2)));
            this.ping.unref?.();
          }
          const { Devices } = await this.request('RequestDeviceList');
          if (this.socket !== socket) throw new Error('Buttplug disconnected');
          for (const device of Devices) this.add(device);
          this.ready = true;
          resolve();
        } catch (error) {
          if (this.socket === socket) this.close();
          reject(error);
        }
      };
    });
  }

  add(device) {
    const name = device.DeviceDisplayName || device.DeviceName;
    const index = device.DeviceIndex;
    const outputs = (device.DeviceMessages?.ScalarCmd ?? [])
      .map((output, Index) => ({
        index, Index, ActuatorType: output.ActuatorType,
        id: 'bp:' + JSON.stringify([name, Index, output.ActuatorType]),
        name: `${name} · ${output.ActuatorType} ${Index + 1}`,
      }))
      .filter(({ ActuatorType }) => ['Vibrate', 'Oscillate'].includes(ActuatorType));
    if (outputs.length) this.devices.set(index, { index, name, outputs });
  }

  outputs() {
    const outputs = [...this.devices.values()].flatMap((device) => device.outputs);
    const counts = new Map();
    for (const { id } of outputs) counts.set(id, (counts.get(id) ?? 0) + 1);
    // Session indexes can change. Never guess which of two identically named outputs was saved.
    return outputs.filter(({ id }) => counts.get(id) === 1);
  }

  isPresent(output) {
    return this.devices.get(output.index)?.outputs.includes(output) === true;
  }

  receive(message) {
    const [type, body] = Object.entries(message)[0];
    if (type === 'DeviceAdded') {
      this.add(body);
      this.onChanged?.();
    }
    if (type === 'DeviceRemoved') {
      const removed = this.devices.get(body.DeviceIndex);
      const wasDefault = this.selected?.index === body.DeviceIndex;
      this.devices.delete(body.DeviceIndex);
      if (wasDefault) this.selected = null;
      if (removed) this.onRemoved?.(removed, wasDefault);
      this.onChanged?.();
    }
    if (type === 'ScanningFinished') this.scanning = false;
    const pending = this.pending.get(body.Id);
    if (!pending) return;
    this.pending.delete(body.Id);
    clearTimeout(pending.timer);
    if (type === 'Error') pending.reject(new Error('Buttplug refused the command'));
    else pending.resolve(body);
  }

  request(type, payload = {}) {
    if (this.socket?.readyState !== this.Socket.OPEN) return Promise.reject(new Error('Buttplug is disconnected'));
    const Id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(Id);
        reject(new Error('Buttplug did not answer'));
      }, 2000);
      this.pending.set(Id, { resolve, reject, timer });
      try {
        this.socket.send(JSON.stringify([{ [type]: { Id, ...payload } }]));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(Id);
        reject(error);
      }
    });
  }

  async scan() {
    this.scanning = true;
    try {
      await this.request('StartScanning');
    } catch (error) {
      this.scanning = false;
      throw error;
    }
  }

  async stopScan() {
    await this.request('StopScanning');
    this.scanning = false;
  }

  select(index, output) {
    const device = this.devices.get(index);
    const channel = device?.outputs.find(({ Index }) => Index === output);
    if (!channel) throw new Error('Select an available device and output');
    this.selected = channel;
  }

  setLevel({ index, Index, ActuatorType }, level) {
    return this.request('ScalarCmd', { DeviceIndex: index, Scalars: [{ Index, ActuatorType, Scalar: level }] });
  }

  fail(message) {
    if (this.ready) this.onLostServer?.();
    this.close();
    this.onError(message);
  }

  close() {
    clearInterval(this.ping);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.ready = false;
    this.scanning = false;
    this.selected = null;
    this.devices.clear();
    for (const { timer, reject } of this.pending.values()) {
      clearTimeout(timer);
      reject(new Error('Buttplug disconnected'));
    }
    this.pending.clear();
  }
}
