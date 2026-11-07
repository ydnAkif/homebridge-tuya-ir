"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DeviceConfigurationHelper = void 0;
const APIInvocationHelper_1 = require("./APIInvocationHelper");
const BaseHelper_1 = require("./BaseHelper");
class DeviceConfigurationHelper extends BaseHelper_1.BaseHelper {
    constructor(config, log) {
        super(config, log);
    }
    static Instance(config, log) {
        if (this._instance) {
            this._instance.config = config;
            this._instance.log = log;
        }
        else {
            this._instance = new this(config, log);
        }
        return this._instance;
    }
    async fetchDevices(deviceId) {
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
        return await Promise.all(remotes.map(async (remote) => {
            var _a;
            if (typeof remote.id !== "string" || !remote.id.trim()) {
                throw new Error("Remote has no valid id; preserving cached accessories.");
            }
            const body = await this.invoke(`${this.apiHost}/v1.0/devices/${remote.id}`);
            if (!body.success || typeof ((_a = body.result) === null || _a === void 0 ? void 0 : _a.id) !== "string" || !body.result.id.trim() || body.result.id !== remote.id) {
                throw new Error("Remote details unavailable; preserving cached accessories.");
            }
            return { ...body.result, config, diy: remote.diy };
        }));
    }
    invoke(endpoint) {
        return new Promise(resolve => {
            APIInvocationHelper_1.APIInvocationHelper.invokeTuyaIrApi(this.log, this.config, endpoint, "GET", {}, resolve);
        });
    }
}
exports.DeviceConfigurationHelper = DeviceConfigurationHelper;
//# sourceMappingURL=DeviceConfigurationHelper.js.map