import { Logger } from "homebridge";
import { TuyaIRConfiguration } from "../model/TuyaIRConfiguration";
import { APIInvocationHelper } from "./APIInvocationHelper";
import { BaseHelper } from "./BaseHelper";

export class DeviceConfigurationHelper extends BaseHelper {

    private static _instance: DeviceConfigurationHelper;

    private constructor(config: TuyaIRConfiguration, log: Logger) {
        super(config, log);
    }

    public static Instance(config: TuyaIRConfiguration, log: Logger) {
        if(this._instance) {
            this._instance.config = config;
            this._instance.log = log;
        } else {
            this._instance = new this(config, log);
        }
        return this._instance;
    }

    async fetchDevices(deviceId: string) {
        // Capture config before asynchronous discovery; never log credentials.
        const config = this.config;
        let remotes = config.configuredRemotes || [];
        if (config.autoFetchRemotesFromServer) {
            const body = await this.invoke(`${this.apiHost}/v2.0/infrareds/${deviceId}/remotes`);
            if (!body.success || !Array.isArray(body.result)) {
                throw new Error("Remote discovery incomplete; preserving cached accessories.");
            }
            remotes = body.result.map(remote => ({ id: remote.remote_id }));
        }
        return await Promise.all(remotes.map(async remote => {
            if (typeof remote.id !== "string" || !remote.id.trim()) {
                throw new Error("Remote has no valid id; preserving cached accessories.");
            }
            const body = await this.invoke(`${this.apiHost}/v1.0/devices/${remote.id}`);
            if (!body.success || typeof body.result?.id !== "string" || !body.result.id.trim() || body.result.id !== remote.id) {
                throw new Error("Remote details unavailable; preserving cached accessories.");
            }
            return { ...body.result, config, diy: remote.diy };
        }));
    }

    private invoke(endpoint: string): Promise<any> {
        return new Promise(resolve => {
            APIInvocationHelper.invokeTuyaIrApi(this.log, this.config, endpoint, "GET", {}, resolve);
        });
    }
}
