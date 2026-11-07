import CryptoJS from 'crypto-js';
import { Logger } from 'homebridge';
import request from "https";
import { URL } from 'url';
import { TuyaIRConfiguration } from '../model/TuyaIRConfiguration';
import { LoginHelper } from './LoginHelper';

export class APIInvocationHelper {
    public static getSignedValuesForGetWithAccessToken(url: URL, config: TuyaIRConfiguration, timestamp: number, accessToken: string) {
        return this.calculateSign(url, config, "GET", timestamp, true, accessToken);
    }

    public static getSignedValuesForGetWithoutAccessToken(url: URL, config: TuyaIRConfiguration, timestamp: number) {
        return this.calculateSign(url, config, "GET", timestamp, false);
    }

    public static invokeTuyaIrApi(log: Logger, config: TuyaIRConfiguration, endpoint: string, method: string, body: object, callback) {
        this.invokeTuyaIrApiWithRetry(log, config, endpoint, method, body, callback, false);
    }

    private static invokeTuyaIrApiWithRetry(log: Logger, config: TuyaIRConfiguration, endpoint: string, method: string, body: object, callback, tokenRetryAttempted: boolean) {
        log.debug(`Calling endpoint ${endpoint} with payload ${JSON.stringify(body)}`);
        const timestamp = new Date().getTime();
        const loginHelper = LoginHelper.Instance(config, log);
        const accessToken = loginHelper.getAccessToken();

        if (!accessToken && !tokenRetryAttempted) {
            log.warn("Tuya access token is missing. Logging in and retrying the API call once.");
            loginHelper.login()
                .then(() => this.invokeTuyaIrApiWithRetry(log, config, endpoint, method, body, callback, true))
                .catch((error) => callback({ success: false, msg: `Unable to obtain Tuya access token: ${error}` }));
            return;
        }

        const emptyBodyForGet = method === "GET"?"":JSON.stringify(body);
        
        const signedParameters = this.calculateSign(new URL(endpoint), config, method, timestamp, true, accessToken, emptyBodyForGet);
        const options = {
            url: endpoint,
            method: method,
            headers: {
                'client_id': config.tuyaAPIClientId,
                'sign': signedParameters.signKey,
                't': timestamp,
                'access_token': accessToken,
                'sign_method': 'HMAC-SHA256',
                'Content-Type': 'application/json'
            }
        };

        const originalCallback = callback;
        let completed = false;
        let deadline: NodeJS.Timeout;
        callback = (body) => {
            if (completed) return;
            completed = true;
            clearTimeout(deadline);
            originalCallback(body);
        };
        const req = request.request(endpoint, options, (incomingMsg) => {
            let responseBodyText = '';
            incomingMsg.on('data', (chunk) => {
                responseBodyText += chunk;
            });

            incomingMsg.on('end', () => {
                if (incomingMsg.statusCode != 200) {
                    log.error("Api call failed with response code " + incomingMsg.statusCode);
                    callback({ success: false, msg: `API call failed with response code ${incomingMsg.statusCode}` });
                } else {
                    let jsonBody;
                    try {
                        jsonBody = JSON.parse(responseBodyText);
                    } catch (error) {
                        jsonBody = { success: false, msg: `Unable to parse body because '${error}'` };
                    }

                    if (this.isTokenInvalid(jsonBody) && !tokenRetryAttempted) {
                        log.warn("Tuya access token expired. Logging in again and retrying the API call once.");
                        loginHelper.login()
                            .then(() => this.invokeTuyaIrApiWithRetry(log, config, endpoint, method, body, callback, true))
                            .catch((error) => callback({ success: false, msg: `Unable to refresh Tuya access token: ${error}` }));
                        return;
                    }

                    log.debug(`API call completed (success=${jsonBody.success}, code=${jsonBody.code || "none"}).`);
                    callback(jsonBody);
                }
            });
        }).on('error', (err) => {
            log.error(err.message, err.stack);
            callback({ msg: `Failed to invoke API '${err.message}'` });
        })

        deadline = setTimeout(() => {
            callback({ success: false, msg: "Tuya request timed out" });
            req.destroy();
        }, 10000);
        deadline.unref();

        if(method != "GET") {
            req.write(JSON.stringify(body));
        }

        req.end();
    }

    private static isTokenInvalid(responseBody): boolean {
        const errorMessage = typeof responseBody.msg === "string" ? responseBody.msg.toLowerCase() : "";
        return responseBody.success === false && (String(responseBody.code) === "1010" || errorMessage.includes("token invalid"));
    }

    private static calculateSign(url: URL, config: TuyaIRConfiguration, httpMethod: string, timestamp: number, withAccessToken: boolean, accessToken = "", body = "") {
        const returnObject = { timestamp: timestamp, signKey: "" };
        const signedParameters = this.stringToSign(url.search, url.pathname, httpMethod, body);
        const signStr = signedParameters.signedUrl;
        
        const str = withAccessToken ? config.tuyaAPIClientId + accessToken + timestamp + signStr : config.tuyaAPIClientId + timestamp + signStr;
        returnObject.signKey = CryptoJS.HmacSHA256(str, config.tuyaAPISecret).toString().toUpperCase();
        return returnObject;
    }

    private static stringToSign(query, url, method, body = "") {
        const sha256 = CryptoJS.SHA256(body);
        return { signedUrl: method + "\n" + sha256 + "\n\n" + url + query, url: url + query };
    }

    
}
