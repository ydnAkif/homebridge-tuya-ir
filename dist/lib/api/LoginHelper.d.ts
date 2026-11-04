import { Logger } from "homebridge";
import { TuyaIRConfiguration } from "../model/TuyaIRConfiguration";
import { BaseHelper } from "./BaseHelper";
export declare class LoginHelper extends BaseHelper {
    private static _instance;
    private accessToken;
    private refreshToken;
    private refreshTimer?;
    private retryTimer?;
    private loginInFlight?;
    private constructor();
    static Instance(config: TuyaIRConfiguration, log: Logger): LoginHelper;
    getAccessToken(): string;
    login(): Promise<void>;
    private performLogin;
    private invokeTuyaLoginAPI;
    refreshAccessToken(): void;
    private configureNextAccessTokenRefresh;
    private extractAccessTokenFromAPIResponse;
    private handleLoginError;
    private clearLoginRetry;
}
//# sourceMappingURL=LoginHelper.d.ts.map