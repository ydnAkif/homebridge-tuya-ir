import { Service, PlatformAccessory, CharacteristicValue } from 'homebridge';
import { TuyaIRPlatform } from '../../platform';
import { BaseAccessory } from './BaseAccessory';
import { ACCommandQueue } from './ACCommandQueue';
import { APIInvocationHelper } from '../api/APIInvocationHelper';

/**
 * Air Conditioner Accessory
 * An instance of this class is created for each accessory your platform registers
 * Each accessory may expose multiple services of different service types.
 */
export class AirConditionerAccessory extends BaseAccessory {
  private service: Service;
  private readonly commandQueue: ACCommandQueue;
  private pendingWrites = 0;
  private writeGeneration = 0;
  private readonly statusPollingIntervalMs: number;
  private modeList = ['Cool', 'Heat', 'Auto'];
  private modeCode: number[] = [];

  private acStates = {
    On: false,
    temperature: 16,
    fan: 0,
    mode: 0,
  };

  constructor(
    private readonly platform: TuyaIRPlatform,
    private readonly accessory: PlatformAccessory,
  ) {
    super(platform, accessory);
    const boundedMs = (value: unknown, fallback: number, maximum: number): number =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0
        ? Math.min(Math.round(value), maximum)
        : fallback;
    this.commandQueue = new ACCommandQueue(
      boundedMs(platform.config.acCommandBatchMs, 250, 1000),
      boundedMs(platform.config.acCommandDelayMs, 1000, 5000),
    );
    const configuredPollingInterval =
      this.configuration.acStatusPollingInterval;
    this.statusPollingIntervalMs =
      configuredPollingInterval >= 60
        ? configuredPollingInterval * 1000
        : 0;
    this.modeCode = [];
    this.modeCode.push(
      this.platform.Characteristic.TargetHeaterCoolerState.COOL,
    );
    this.modeCode.push(
      this.platform.Characteristic.TargetHeaterCoolerState.HEAT,
    );
    this.modeCode.push(
      this.platform.Characteristic.TargetHeaterCoolerState.AUTO,
    );

    this.accessory
      .getService(this.platform.Service.AccessoryInformation)
      ?.setCharacteristic(
        this.platform.Characteristic.Manufacturer,
        accessory.context.device.brand || 'Unknown',
      )
      .setCharacteristic(
        this.platform.Characteristic.Model,
        accessory.context.device.model || 'Unknown',
      )
      .setCharacteristic(
        this.platform.Characteristic.SerialNumber,
        accessory.context.device.id,
      );
    this.service =
      this.accessory.getService(this.platform.Service.HeaterCooler) ||
      this.accessory.addService(this.platform.Service.HeaterCooler);
    this.service.setCharacteristic(
      this.platform.Characteristic.Name,
      accessory.context.device.name,
    );

    this.service
      .getCharacteristic(this.platform.Characteristic.Active)
      .onSet(this.setOn.bind(this))
      .onGet(this.getOn.bind(this));

    this.service
      .getCharacteristic(this.platform.Characteristic.TargetHeaterCoolerState)
      .onSet(this.setHeatingCoolingState.bind(this))
      .onGet(this.getHeatingCoolingState.bind(this));

    this.service
      .getCharacteristic(this.platform.Characteristic.CurrentTemperature)
      .onGet(this.getCurrentTemperature.bind(this));

    this.service
      .getCharacteristic(
        this.platform.Characteristic.CoolingThresholdTemperature,
      )
      .onGet(this.getCoolingThresholdTemperatureCharacteristic.bind(this))
      .onSet(this.setCoolingThresholdTemperatureCharacteristic.bind(this));

    this.service
      .getCharacteristic(
        this.platform.Characteristic.HeatingThresholdTemperature,
      )
      .onGet(this.getCoolingThresholdTemperatureCharacteristic.bind(this))
      .onSet(this.setCoolingThresholdTemperatureCharacteristic.bind(this));

    this.service
      .getCharacteristic(this.platform.Characteristic.RotationSpeed)
      .setProps({
        unit: undefined,
        minValue: 0,
        maxValue: 3,
        minStep: 1,
      })
      .onGet(this.getRotationSpeedCharacteristic.bind(this))
      .onSet(this.setRotationSpeedCharacteristic.bind(this));
    this.refreshStatus();
    if (this.statusPollingIntervalMs === 0) {
      this.log.info(
        `${this.accessory.displayName}: automatic AC status polling is disabled to conserve Tuya API calls.`,
      );
    } else {
      this.log.info(
        `${this.accessory.displayName}: AC status will refresh every ${configuredPollingInterval} seconds.`,
      );
    }
    this.getTemperatureRange();
  }

  getTemperatureRange() {
    APIInvocationHelper.invokeTuyaIrApi(
      this.log,
      this.configuration,
      `${this.configuration.apiHost}/v1.0/iot-03/devices/${this.accessory.context.device.id}/specification`,
      'GET',
      {},
      (body) => {
        let temperatureConfig = {
          min: 16,
          max: 26,
          step: 1,
        };
        if (body.success) {
          try {
            temperatureConfig = JSON.parse(
              body.result.functions.filter((v) => v.code === 'T')[0].values,
            );
          } catch (e) {
            this.log.error(
              `Failed to parse AC temperature range due to error ${e}. Using defaults.`,
            );
          }
        } else {
          this.log.error(
            `Failed to get AC temperature range. Using defaults. ${body.msg}`,
          );
        }
        this.service
          .getCharacteristic(
            this.platform.Characteristic.CoolingThresholdTemperature,
          )
          .setProps({
            minValue: temperatureConfig.min,
            maxValue: temperatureConfig.max,
            minStep: temperatureConfig.step,
          });
        this.service
          .getCharacteristic(
            this.platform.Characteristic.HeatingThresholdTemperature,
          )
          .setProps({
            minValue: temperatureConfig.min,
            maxValue: temperatureConfig.max,
            minStep: temperatureConfig.step,
          });
        this.log.debug('Minimum Temperature: ' + temperatureConfig.min);
        this.log.debug('Maximum Temperature: ' + temperatureConfig.max);
      },
    );
  }
  /**
   * Load latest device status.
   */
  refreshStatus() {
    const generation = this.writeGeneration;
    this.getACStatus(
      this.parentId,
      this.accessory.context.device.id,
      (body) => {
        if (!body.success) {
          this.log.error(`Failed to get AC status due to error ${body.msg}`);
        } else if (this.pendingWrites > 0 || generation !== this.writeGeneration) {
          this.log.debug(`${this.accessory.displayName}: ignoring AC status response overlapping local commands.`);
        } else {
          this.log.debug(
            `${this.accessory.displayName} status is ${JSON.stringify(
              body.result,
            )}`,
          );
          this.acStates.On = body.result.power === '1' ? true : false;
          this.acStates.mode =
            this.modeCode[body.result.mode as number] ||
            this.platform.Characteristic.TargetHeaterCoolerState.AUTO;
          const reportedTemperature = Number(body.result.temp);
          if (body.result.temp != null && body.result.temp !== '' && Number.isFinite(reportedTemperature)) {
            this.acStates.temperature = reportedTemperature;
          }
          this.acStates.fan = body.result.wind as number;
          this.service.updateCharacteristic(
            this.platform.Characteristic.Active,
            this.acStates.On,
          );
          this.service.updateCharacteristic(
            this.platform.Characteristic.TargetHeaterCoolerState,
            this.acStates.mode,
          );
          this.updateTargetTemperature(this.acStates.temperature);
          this.service.updateCharacteristic(
            this.platform.Characteristic.CurrentTemperature,
            this.acStates.temperature,
          );
          this.service.updateCharacteristic(
            this.platform.Characteristic.RotationSpeed,
            this.acStates.fan,
          );
        }
        if (this.statusPollingIntervalMs > 0) {
          setTimeout(
            this.refreshStatus.bind(this),
            this.statusPollingIntervalMs,
          );
        }
      },
    );
  }

  async setOn(value: CharacteristicValue): Promise<void> {
    const command = (value as boolean) ? 1 : 0;
    await new Promise<void>((resolve, reject) => this.sendACCommand(
      this.parentId,
      this.accessory.context.device.id,
      'power',
      command,
      (body) => {
        if (!body.success) {
          reject(new this.platform.api.hap.HapStatusError(this.platform.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE));
          this.log.error(
            `Failed to change status of ${this.accessory.displayName} due to error ${body.msg}`,
          );
        } else {
          resolve();
          this.log.info(
            `${this.accessory.displayName} is now ${
              command == 0 ? 'Off' : 'On'
            }`,
          );
          this.acStates.On = value as boolean;
        }
      },
    ));
  }

  getOn(): CharacteristicValue {
    return this.acStates.On;
  }

  async setHeatingCoolingState(value: CharacteristicValue): Promise<void> {
    const val = value as number;
    let command = 2;
    if (val == this.platform.Characteristic.TargetHeaterCoolerState.COOL)
      command = 0;
    if (val == this.platform.Characteristic.TargetHeaterCoolerState.HEAT)
      command = 1;

    await new Promise<void>((resolve, reject) => this.sendACCommand(
      this.parentId,
      this.accessory.context.device.id,
      'mode',
      command,
      (body) => {
        if (!body.success) {
          reject(new this.platform.api.hap.HapStatusError(this.platform.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE));
          this.log.error(
            `Failed to change ${this.accessory.displayName} mode due to error ${body.msg}`,
          );
        } else {
          resolve();
          this.log.info(
            `${this.accessory.displayName} mode is ${this.modeList[command]}`,
          );
          this.acStates.mode = val;
        }
      },
    ));
  }

  getHeatingCoolingState(): CharacteristicValue {
    return this.acStates.mode;
  }

  getCoolingThresholdTemperatureCharacteristic(): CharacteristicValue {
    return this.acStates.temperature;
  }

  async setCoolingThresholdTemperatureCharacteristic(value: CharacteristicValue): Promise<void> {
    const command = value as number;
    await new Promise<void>((resolve, reject) => this.sendACCommand(
      this.parentId,
      this.accessory.context.device.id,
      'temp',
      command,
      (body) => {
        if (!body.success) {
          reject(new this.platform.api.hap.HapStatusError(this.platform.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE));
          this.log.error(
            `Failed to change ${this.accessory.displayName} temperature due to error ${body.msg}`,
          );
        } else {
          resolve();
          this.log.info(
            `${this.accessory.displayName} temperature is set to ${command} degrees.`,
          );
          this.acStates.temperature = command;
          this.updateTargetTemperature(command);
          this.service.updateCharacteristic(
            this.platform.Characteristic.CurrentTemperature,
            command,
          );
        }
      },
    ));
  }

  private updateTargetTemperature(value: number): void {
    this.service.updateCharacteristic(this.platform.Characteristic.HeatingThresholdTemperature, value);
    this.service.updateCharacteristic(this.platform.Characteristic.CoolingThresholdTemperature, value);
  }

  getRotationSpeedCharacteristic(): CharacteristicValue {
    return this.acStates.fan;
  }

  async setRotationSpeedCharacteristic(value: CharacteristicValue): Promise<void> {
    //Change fan speed
    const command = value as number;

    await new Promise<void>((resolve, reject) => this.sendACCommand(
      this.parentId,
      this.accessory.context.device.id,
      'wind',
      command,
      (body) => {
        if (!body.success) {
          reject(new this.platform.api.hap.HapStatusError(this.platform.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE));
          this.log.error(
            `Failed to change ${this.accessory.displayName} fan due to error ${body.msg}`,
          );
        } else {
          resolve();
          this.log.info(
            `${this.accessory.displayName} Fan is set to ${
              command == 0 ? 'auto' : command
            }.`,
          );
          this.acStates.fan = command;
        }
      },
    ));
  }

  getCurrentTemperature(): CharacteristicValue {
    return this.acStates.temperature;
  }

  sendACCommand(
    deviceId: string,
    remoteId: string,
    command: string,
    value: string | number,
    cb,
  ) {
    const commandObj = {
      code: command,
      value: value,
    };
    this.pendingWrites++;
    this.writeGeneration++;
    this.log.debug(`Queued AC command: ${JSON.stringify(commandObj)}`);
    void this.commandQueue.enqueue(command, value, () => new Promise<void>((resolve, reject) => {
      this.log.debug(`Sending AC command: ${JSON.stringify(commandObj)}`);
      APIInvocationHelper.invokeTuyaIrApi(
        this.log,
        this.configuration,
        this.configuration.apiHost +
          `/v2.0/infrareds/${deviceId}/air-conditioners/${remoteId}/command`,
        'POST',
        commandObj,
        (body) => {
          if (body && body.success) {
            cb(body);
            resolve();
          } else {
            reject(new Error(body?.msg || 'Tuya AC command failed'));
          }
        },
      );
    })).catch(error => cb({ success: false, msg: String(error) })).finally(() => {
      this.pendingWrites--;
    });
  }

  getACStatus(deviceId: string, remoteId: string, cb) {
    this.log.debug('Getting AC Status');
    APIInvocationHelper.invokeTuyaIrApi(
      this.log,
      this.configuration,
      this.configuration.apiHost +
        `/v2.0/infrareds/${deviceId}/remotes/${remoteId}/ac/status`,
      'GET',
      {},
      (body) => {
        cb(body);
      },
    );
  }
}
