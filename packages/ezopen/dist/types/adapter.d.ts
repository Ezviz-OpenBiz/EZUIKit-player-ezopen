import * as StreamIO from '@ezuikit/stream-io';
import StreamIO__default, { StreamTransport, IWebTransportOptions } from '@ezuikit/stream-io';
import * as I18n from '@ezuikit/utils-i18n';
import I18n__default from '@ezuikit/utils-i18n';
import * as _ezuikit_utils_service_dist_types_fetch from '@ezuikit/utils-service/dist/types/fetch';
import { LoggerCls } from '@ezuikit/utils-logger/dist/types/logger';
import { LoggerOptions } from '@ezuikit/utils-logger';
import Service, { DeviceCapacityRes, DeviceInfoRes } from '@ezuikit/utils-service';
import { EzopenURL } from '@ezuikit/utils-tools';
import { PlayerPluginRecord } from '@ezuikit/player-plugin-record';
import EventEmitter from 'eventemitter3';

/**
 * 环境
 */
interface PlayerEnv {
    domain: string;
    wsUrl?: string;
}
/** 取流层重试阶段 */
type PlayerRetryStage = "retry" | "reconnected" | "giveup";
/** 触发取流层重试的原因 */
type PlayerRetryReason = "errorcode" | "timeout" | "networkerror" | "heartbeat";
/**
 * 播放器重试状态回调载荷
 *
 * `reconnected` 只表示传输连接已重新建立并已补发取流命令，不代表媒体已经恢复；
 * 真正恢复播放仍以之后收到流头/首帧为准。
 */
interface PlayerRetryInfo {
    stage: PlayerRetryStage;
    reason: PlayerRetryReason;
    retryCount: number;
    delay: number;
    transport: "hls" | "jsdecoder" | "webtransport";
    errorCode: number | string | null;
}
type PlayerRetryCallback = (info: Readonly<PlayerRetryInfo>) => void | Promise<void>;
/** 子码流因服务端拒绝而切到主码流后的通知载荷 */
interface PlayerStreamSwitchInfo {
    errorCode: number | string;
    fromStream: 2;
    toStream: 1;
    transport: "jsdecoder" | "webtransport";
}
type PlayerStreamSwitchCallback = (info: Readonly<PlayerStreamSwitchInfo>) => void | Promise<void>;
interface PlayerOptions {
    /**
     * dom id
     */
    id: string;
    /**
     * 视频封面
     */
    poster?: string;
    /**
     * 播放地址
     */
    url: string;
    /**
     *
     */
    accessToken?: string;
    /**
     * 自动播放
     */
    autoPlay?: boolean;
    /**
     * 是否开启音频
     */
    audio?: boolean;
    /**
     * 环境变量
     */
    env?: PlayerEnv;
    /**
     * 打开流信息回调，监听 streamInfoCB 事件
     * 0 : 每次都回调
     * 1 : 只回调一次
     * 注意：会影响性能
     * 默认值 1
     */
    streamInfoCBType: 0 | 1;
    /**
     * 取流层重试状态回调
     *
     * - `retry`：已决定重试，旧连接关闭后将按 `delay` 重开
     * - `reconnected`：播放中的传输连接已重建，媒体数据尚未确认恢复；起播阶段的重试成功
     *   不额外回调该阶段，而是由原 `play/openStream` Promise 与首帧回调表示成功
     * - `giveup`：重试预算用尽或遇到不可重试错误
     *
     * 回调仅用于观察状态；回调抛错不会中断播放器内部重试。
     */
    onRetry?: PlayerRetryCallback;
    /**
     * `forceStreamSwitch` 成功把直播子码流切到主码流并建立新连接后的通知。
     * 回调只包含错误码、切换前后码流及传输类型，不包含可能携带鉴权信息的播放地址。
     */
    onForceStreamSwitch?: PlayerStreamSwitchCallback;
}
interface IResult<T> {
    data?: T;
    code?: number;
    msg?: string;
}
interface IFrameInfo {
    codecType: number;
    videoFormatName?: string;
    width: number;
    height: number;
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
}
/**
 * WebSocket 重连配置
 *
 * 重试与检测已整体下沉到取流层（`@ezuikit/stream-io`）：io 负责错误码 / 取流超时 / 网络错误 /
 * 心跳断供的判定与重试，内核不再自带重连状态机（退避、总重试窗口、代次、委托上层换机房）。
 * 本配置的 `enabled` / `maxRetry` / `retryDelay` / `dataTimeout` 原样映射为 io 的重试选项
 * （见 `reconnect/config.ts` 的 `resolveStreamRetry`），其余字段只为兼容旧调用方保留、已无作用。
 */
interface ReconnectConfig {
    /**
     * 是否启用自动重连
     *
     * 映射为 io：`false` 时 `maxRetries` 置 0（只关重试，检测仍照常，失败经 `onError` 交回）。
     * @default true
     */
    enabled?: boolean;
    /**
     * 最大重试次数（不含首次播放）
     *
     * 映射为 io 的 `maxRetries`：`0` 关重试、`-1` 不限次。io 以「收到数据即清零」计连续重试次数。
     * @default 5
     */
    maxRetry?: number;
    /**
     * 重试延迟时间（毫秒）
     *
     * 映射为 io 的 `retryDelay`（错误码 / 取流超时 / 心跳断供的重试延时；网络错误用 io 的 `networkRetryDelay`，缺省跟随它）。
     * @default 1500
     */
    retryDelay?: number;
    /**
     * @deprecated 内核重连状态机已移除，退避由 io 的固定 `retryDelay` 取代，本字段无作用。保留仅为兼容旧配置。
     */
    firstDelay?: number;
    /**
     * @deprecated 内核重连状态机已移除，io 不做指数退避，本字段无作用。保留仅为兼容旧配置。
     */
    backoffFactor?: number;
    /**
     * @deprecated 内核重连状态机已移除，io 不做退避抖动，本字段无作用。保留仅为兼容旧配置。
     */
    jitterRatio?: number;
    /**
     * @deprecated 内核重连状态机已移除，io 不做退避上限，本字段无作用。保留仅为兼容旧配置。
     */
    maxDelay?: number;
    /**
     * @deprecated 内核重连状态机已移除，io 以「收到数据即清零」的连续重试次数（`maxRetry`）约束，
     * 不再有总重试窗口。本字段无作用，保留仅为兼容旧配置。
     */
    maxRetryWindow?: number;
    /**
     * @deprecated 重连不再由内核串行停流，本字段无作用。保留仅为兼容旧配置。
     */
    stopTimeout?: number;
    /**
     * 数据流超时时间（毫秒）- 超过此时间未收到数据则触发重连
     *
     * 检测由取流层（`@ezuikit/stream-io`）完成，本值同时作为它的：
     * - 心跳检查：取流中最后一份数据之后满该时长仍无新数据（断供）
     * - 取流超时：建连成功后该时长内一份数据都没有（取流层下限 8000ms）
     *
     * `0` 或关闭重连（`enabled: false`）即不检测。HLS 不受此项影响。
     * @default 10000
     */
    dataTimeout?: number;
    /**
     * 数据流检测间隔（毫秒）
     *
     * @deprecated 已无作用：取流层按最后一次收到数据的时刻精确计时，不再轮询。保留仅为兼容旧配置
     * @default 10000
     */
    dataCheckInterval?: number;
    /**
     * @deprecated 内核重连状态机已移除，io 用尽重试后一律经 `onError` / reject 把失败交给上层，
     * 等价于本字段恒为 `true`。保留仅为兼容旧配置，传任何值都不再改变行为。
     *
     * 影响：以前 `delegate: false` 时服务端错误码（如 7005）走内核同机房重连、用尽才交上层；
     * 现在这类失败由 io 按重试预算（`maxRetry`）重试，用尽即交上层，不再有「同机房优先」语义。
     */
    delegate?: boolean;
}
interface IBufferItem {
    /** 片段数据  */
    buf: Uint8Array;
    /** 片段 url */
    url: string;
    /** 片段时长 */
    duration: number;
    /** hls 片段的时间 格式 20260802000108 */
    deviceTime?: string;
    /** hls 片段类型 */
    type?: "map" | "part" | "segment";
}

declare class ESCanvas {
  constructor(szCanvasId: any);
  m_iCanvasWidth: any;
  m_iCanvasHeight: any;
  m_iHorizontalResolution: number;
  m_iVerticalResolution: number;
  m_szDisplayMode: string;
  m_szVideoFormat: string;
  setDrawMutiShapeOneTime(bDrawMuti: any): void;
  setMaxShapeSupport(iMax: any): void;
  getMaxShapeSupport(): number;
  setDrawStatus(bDrawStatus: any, cbCallback?: any): void;
  setShapeType(szType: any): void;
  setCurrentShapeInfo(oShapeInfo: any): void;
  getShapeType(): string;
  getAllShapesInfo(): (
    | {
        szType: any;
        szGridMap: any;
        iGridColNum: any;
        iGridRowNum: any;
        szText?: undefined;
        szEnabled?: undefined;
        szOSDType?: undefined;
        iPositionX?: undefined;
        iPositionY?: undefined;
        szDateStyle?: undefined;
        szClockType?: undefined;
        szDisplayWeek?: undefined;
        szId?: undefined;
        szAlignment?: undefined;
        aPoint?: undefined;
        bChoosed?: undefined;
      }
    | {
        szType: any;
        szText: any;
        szEnabled: any;
        szOSDType: any;
        iPositionX: any;
        iPositionY: any;
        szDateStyle: any;
        szClockType: any;
        szDisplayWeek: any;
        szId: any;
        szAlignment: any;
        szGridMap?: undefined;
        iGridColNum?: undefined;
        iGridRowNum?: undefined;
        aPoint?: undefined;
        bChoosed?: undefined;
      }
    | {
        szType: any;
        aPoint: any;
        szId: any;
        bChoosed: any;
        szGridMap?: undefined;
        iGridColNum?: undefined;
        iGridRowNum?: undefined;
        szText?: undefined;
        szEnabled?: undefined;
        szOSDType?: undefined;
        iPositionX?: undefined;
        iPositionY?: undefined;
        szDateStyle?: undefined;
        szClockType?: undefined;
        szDisplayWeek?: undefined;
        szAlignment?: undefined;
      }
  )[];
  deleteRepeatPolyonById(id: any): void;
  getShapesInfoByType(szType: any): (
    | {
        szType: any;
        szGridMap: any;
        iGridColNum: any;
        iGridRowNum: any;
        szText?: undefined;
        szEnabled?: undefined;
        szOSDType?: undefined;
        iPositionX?: undefined;
        iPositionY?: undefined;
        szDateStyle?: undefined;
        szClockType?: undefined;
        szDisplayWeek?: undefined;
        szId?: undefined;
        szAlignment?: undefined;
        iPolygonType?: undefined;
        iMinClosed?: undefined;
        iMaxPointNum?: undefined;
        iEditType?: undefined;
        aPoint?: undefined;
        bClosed?: undefined;
        szTips?: undefined;
        szDrawColor?: undefined;
        szFillColor?: undefined;
        iTranslucent?: undefined;
        iLineType?: undefined;
        iDirection?: undefined;
        iArrowType?: undefined;
        aCrossArrowPoint?: undefined;
      }
    | {
        szType: any;
        szText: any;
        szEnabled: any;
        szOSDType: any;
        iPositionX: any;
        iPositionY: any;
        szDateStyle: any;
        szClockType: any;
        szDisplayWeek: any;
        szId: any;
        szAlignment: any;
        szGridMap?: undefined;
        iGridColNum?: undefined;
        iGridRowNum?: undefined;
        iPolygonType?: undefined;
        iMinClosed?: undefined;
        iMaxPointNum?: undefined;
        iEditType?: undefined;
        aPoint?: undefined;
        bClosed?: undefined;
        szTips?: undefined;
        szDrawColor?: undefined;
        szFillColor?: undefined;
        iTranslucent?: undefined;
        iLineType?: undefined;
        iDirection?: undefined;
        iArrowType?: undefined;
        aCrossArrowPoint?: undefined;
      }
    | {
        szType: any;
        szId: any;
        iPolygonType: any;
        iMinClosed: any;
        iMaxPointNum: any;
        iEditType: any;
        aPoint: any;
        bClosed: any;
        szTips: any;
        szDrawColor: any;
        szFillColor: any;
        iTranslucent: any;
        szGridMap?: undefined;
        iGridColNum?: undefined;
        iGridRowNum?: undefined;
        szText?: undefined;
        szEnabled?: undefined;
        szOSDType?: undefined;
        iPositionX?: undefined;
        iPositionY?: undefined;
        szDateStyle?: undefined;
        szClockType?: undefined;
        szDisplayWeek?: undefined;
        szAlignment?: undefined;
        iLineType?: undefined;
        iDirection?: undefined;
        iArrowType?: undefined;
        aCrossArrowPoint?: undefined;
      }
    | {
        szType: any;
        szId: any;
        aPoint: any;
        szTips: any;
        iLineType: any;
        iDirection: any;
        iArrowType: any;
        szDrawColor: any;
        aCrossArrowPoint: any;
        szGridMap?: undefined;
        iGridColNum?: undefined;
        iGridRowNum?: undefined;
        szText?: undefined;
        szEnabled?: undefined;
        szOSDType?: undefined;
        iPositionX?: undefined;
        iPositionY?: undefined;
        szDateStyle?: undefined;
        szClockType?: undefined;
        szDisplayWeek?: undefined;
        szAlignment?: undefined;
        iPolygonType?: undefined;
        iMinClosed?: undefined;
        iMaxPointNum?: undefined;
        iEditType?: undefined;
        bClosed?: undefined;
        szFillColor?: undefined;
        iTranslucent?: undefined;
      }
    | {
        szType: any;
        iEditType: any;
        aPoint: any;
        szTips: any;
        szDrawColor: any;
        szFillColor: any;
        iTranslucent: any;
        szGridMap?: undefined;
        iGridColNum?: undefined;
        iGridRowNum?: undefined;
        szText?: undefined;
        szEnabled?: undefined;
        szOSDType?: undefined;
        iPositionX?: undefined;
        iPositionY?: undefined;
        szDateStyle?: undefined;
        szClockType?: undefined;
        szDisplayWeek?: undefined;
        szId?: undefined;
        szAlignment?: undefined;
        iPolygonType?: undefined;
        iMinClosed?: undefined;
        iMaxPointNum?: undefined;
        bClosed?: undefined;
        iLineType?: undefined;
        iDirection?: undefined;
        iArrowType?: undefined;
        aCrossArrowPoint?: undefined;
      }
    | {
        szType: any;
        aPoint: any;
        szGridMap?: undefined;
        iGridColNum?: undefined;
        iGridRowNum?: undefined;
        szText?: undefined;
        szEnabled?: undefined;
        szOSDType?: undefined;
        iPositionX?: undefined;
        iPositionY?: undefined;
        szDateStyle?: undefined;
        szClockType?: undefined;
        szDisplayWeek?: undefined;
        szId?: undefined;
        szAlignment?: undefined;
        iPolygonType?: undefined;
        iMinClosed?: undefined;
        iMaxPointNum?: undefined;
        iEditType?: undefined;
        bClosed?: undefined;
        szTips?: undefined;
        szDrawColor?: undefined;
        szFillColor?: undefined;
        iTranslucent?: undefined;
        iLineType?: undefined;
        iDirection?: undefined;
        iArrowType?: undefined;
        aCrossArrowPoint?: undefined;
      }
  )[];
  setShapesInfoByType(szType: any, aShapesInfo: any): void;
  addOSDShape(szText: any, szEnabled: any, iStartX: any, iStartY: any, oExtend: any): void;
  selectShapeById(szShapeType: any, szId: any): void;
  setCanvasSize(iWidth: any, iHeight: any): void;
  setDrawStyle(szBorderColor: any, szFillColor: any, iTranslucent: any): void;
  clearAllShape(): void;
  clearShapeByType(szType: any): void;
  deleteShape(iShapeIndex: any): void;
  updateCanvas(szCanvasId: any): void;
  resizeCanvas(): void;
  resize(width: number, height: number): void;
  canvasRedraw(): void;
  destroy(): void;
  [CANVAS]: any;
  [CONTEXT]: any;
  [SHAPES]: any[];
  [DRAWSTATUS]: boolean;
  [SHAPETYPE]: string;
  [MAXSHAPENUMSUPPORT]: number;
  [DRAWSHAPEMULTIONETIME]: boolean;
  [CURRENTSHAPEINFO]: {};
  [EVENTCALLBACK]: any;
  [SHAPESTYLE]: {
    szDrawColor: string;
    szFillColor: string;
    iTranslucent: number;
  };
  [POLYGONDRAWING]: boolean;
}
declare const CANVAS: unique symbol;
declare const CONTEXT: unique symbol;
declare const SHAPES: unique symbol;
declare const DRAWSTATUS: unique symbol;
declare const SHAPETYPE: unique symbol;
declare const MAXSHAPENUMSUPPORT: unique symbol;
declare const DRAWSHAPEMULTIONETIME: unique symbol;
declare const CURRENTSHAPEINFO: unique symbol;
declare const EVENTCALLBACK: unique symbol;
declare const SHAPESTYLE: unique symbol;
declare const POLYGONDRAWING: unique symbol;

declare const JSPlayCtrl: any;

interface IPlayerWindowOptions {
    container: HTMLElement;
    id: string;
    onCurrentFullScreenChange?: (event: Event) => void;
    dpr?: number;
    player: EZopenPlayer;
}
/**
 * @description 播放器窗口
 * @warn 后续会弱化 id
 */
declare class PlayerWindow {
    id: string;
    width: number;
    height: number;
    private readonly _canvasWidth;
    private readonly _canvasHeight;
    dpr: number;
    canvasId: string;
    $canvas: HTMLCanvasElement | null;
    _options: IPlayerWindowOptions;
    private readonly _$container;
    private readonly _player;
    __EZOPEN__CANVAS_MIN_SIZE__: number;
    /** canvas 最大边默认值 [width, height] */
    __EZOPEN__CANVAS_MAX_SIZE_DEFAULT__: [number, number];
    constructor(options: IPlayerWindowOptions);
    /**
     * @description 渲染播放器窗口
     * @returns
     */
    private _render;
    /**
     * @description canvas 隐藏 （由于 v3 切换播放地址时 上个canvas 还在 页面resize canvas 会崩溃 变成白色， 使用改方法配合 reRenderCanvas）
     */
    hide(): void;
    /**
     * @description 销毁播放器窗口
     */
    destroy(): void;
    private _removeCanvas;
    /**
     * 重置canvas的尺寸
     */
    resize(width?: number, height?: number): void;
    /**
     * 获取 canvas 最大边限制 [width, height]，未配置时取默认值 [2000, 2000]
     */
    private _getCanvasMaxSize;
    /**
     * 按最大边等比限制尺寸：任一边超出对应最大值时，以两者中更小的缩放比等比缩小
     */
    private _clampSizeByMaxSide;
    /**
     * 根据视频宽高 * dpr 设置 canvas 尺寸，超出最大边（canvasMaxSize，默认 [2000, 2000]）时以最大边为准等比缩放，缩放后任一边不大于 __EZOPEN__CANVAS_MIN_SIZE__ 则不设置
     */
    private _setResolutionSizeByVideo;
    /**
     *
     * @param {boolean} remove 是否移除
     * @returns
     */
    reRenderCanvas(remove?: boolean): void;
}

interface WasmDecoderStatue {
    bSupHardOrSoft: boolean;
    bSupHardDecAVC: boolean;
    bSupHardDecHEVC: boolean;
    cmd: "loaded" | "onebyone";
    errorCode: number;
    status: any;
}

type Zoom3DCallback = (oRECT?: any) => void;

type SnapshotFmt = "jpeg";

/**
 * @description 插件管理系统
 */
declare class PluginManager {
    context: EZopenPlayer;
    plugins: Map<string, PlayerPluginRecord>;
    constructor(player: EZopenPlayer);
    /**
     * @description 注册插件做个插件
     * @param plugins
     */
    usePlugins(plugins: PlayerPluginRecord[]): Promise<void>;
    /**
     * @description 注册插件
     * @param plugins
     */
    use(plugin: PlayerPluginRecord): Promise<void>;
    /**
     * @description 通过name销毁指定插件
     * @param {string} name 插件名
     */
    destroyByName(name: string): void;
    /**
     * @description 销毁插件
     */
    destroy(): void;
}

/***
 *  鱼眼矫正
 *
 */
declare class FECCorrect {
    _FECSplitIds: string | undefined;
    _canvasFECSubPort: Map<any, any>;
    _correctType: any;
    private readonly _player;
    constructor(player: EZopenPlayer);
    _supportFEC(): boolean | undefined;
    init(): void;
    /**
     * @description 设置矫正类型
     * @param type
     * @param ids
     * @returns
     */
    setFECCorrectType(type: any, ids?: string): Promise<unknown>;
    /**
     * @description 设置 2D 鱼眼矫正旋转参数
     * @param {number} port 鱼眼端口 主屏默认为 0
     * @param {Object} param2d
     */
    setFEC2DParam(port: number, param2d: any): any;
    /**
     * @description 设置 3D 矫正视角参数
     * @param {FECViewParam} param
     * @returns {Promise<boolean>}  true: 成功  false: 失败  undefined: 不支持
     */
    setFEC3DViewParam(param: any): Promise<boolean>;
    /**
     * @description  获取 3D 矫正视角参数
     * @param {FECGetViewParam} param
     * @returns {Promise<object>}
     */
    get3DViewParam(param: any): Promise<unknown>;
    getFECSubPortMap(): Map<any, any>;
    /**
     * @description 创建分屏画面
     * @returns
     */
    private _createSplitCanvas;
    private _matchUpDateType;
    /**
     * @description 给分屏添加mouse事件
     * @param {string} canvasId
     * @param {{correctType: string}} type
     * @returns
     */
    private _spliceCanvasMouseEvents;
    /**
     * @description 清空所有鱼眼子端口 不包括主窗口
     */
    private _closeFECAllSubWnd;
}

/**
 * 设置水印参数
 *
 * 水印分两种类型，由 `fontRotate.fFillFullScreen` 决定：
 * - `true`：全屏平铺（斜体）水印，全局只有一个，后设置的会覆盖先设置的；
 * - `false`：单行水印，可以叠加设置多个。
 *
 * @example 全屏平铺水印（fFillFullScreen 为 true，行列数由 fontNumber 控制）
 * ```ts
 * player.setWaterMark({
 *   fontString: ["EZVIZ-watermark", "2026/03/18"], // 多行文案
 *   startPos: { fX: 0, fY: 0 },
 *   fontColor: { fR: 1, fG: 1, fB: 1, fA: 0.7 }, // [0,1]，= number / 255
 *   fontSize: { nFontWidth: 48, nFontHeight: 48 }, // 以 1920×1080 为基准，随窗口等比缩放
 *   fontRotate: { fRotateAngle: 45, fFillFullScreen: true },
 *   fontNumber: { nRowNumber: 4, nColNumber: 4 }, // 取值范围 [3,13]
 *   space: 2,
 * });
 * ```
 *
 * @example 单行水印（fFillFullScreen 为 false，可多次调用叠加不同位置）
 * ```ts
 * player.setWaterMark({
 *   fontString: ["左上角水印"],
 *   startPos: { fX: 0.02, fY: 0.02 },
 *   fontColor: { fR: 1, fG: 0, fB: 0, fA: 1 },
 *   fontSize: { nFontWidth: 32, nFontHeight: 32 },
 *   fontRotate: { fRotateAngle: 0, fFillFullScreen: false },
 * });
 * player.setWaterMark({
 *   fontString: ["右下角水印"],
 *   startPos: { fX: 0.8, fY: 0.9 },
 *   fontRotate: { fRotateAngle: 0, fFillFullScreen: false },
 * });
 * ```
 *
 * @example 通过 closeSingleWater 清除之前设置的所有单行水印（其余字段会被忽略）
 * ```ts
 * player.setWaterMark({ fontString: [], closeSingleWater: true });
 * ```
 */
interface WaterMarkParams {
    /** 文本信息（必填） */
    fontString: string[];
    /** 文本位置 字体的位置，fX 表示横坐标，fY 表示纵坐标，取值范围为[0,1]，左上角是原点。 */
    startPos?: {
        fX: number;
        fY: number;
    };
    /** 字体颜色信息，取值范围 [0,1] (number/255)。其中 fA 表示透明度，0 时完全透明不显示。 */
    fontColor?: {
        fR: number;
        fG: number;
        fB: number;
        fA: number;
    };
    /** 字体大小，字体宽高设置不一样时，显示出来字体大小为宽高中较小值。建议取值 [0~canvasWidth */
    fontSize?: {
        nFontWidth: number;
        nFontHeight: number;
    };
    /** 字体旋转角度 字体旋 转参数，①fRotateAngle 为旋转角度，单位度（0~360 度）。②fFillFullScreen 为 true 表示铺满全屏，会在 canvas 中斜体显示 n 个，false 表示只显示一行。 */
    fontRotate?: {
        fRotateAngle: number;
        fFillFullScreen: boolean;
    };
    /** 字体 */
    fontFamily?: string;
    /** 当平铺斜体水印时，即 FontRotate. fFillFullScreen 为 true 时，需要用到此参数。nRowNumber 表示行数，nColNumber 列数。会显示 4 行 5 列的斜体水印。取值范围[3,13]。 */
    fontNumber?: {
        nRowNumber: number;
        nColNumber: number;
    };
    /** 多行字间距：建议取值范围>1。 */
    space?: number;
    /**
     * 为 true 时清除之前设置的所有单行水印，此时其余字段被忽略，
     * 且 `fontRotate.fFillFullScreen` 会被强制按 false 处理（不会影响全屏平铺水印）。
     * 等价于 `player.setWaterMark("closeSingleWater")`。
     */
    closeSingleWater?: boolean;
    /** @since 8.0.8  8.2.2 开始不支持外部设置 */
    pstCanvasAdapt: {
        /**
         * 自适应模式
         * 0 表示水印行列数/水印大小均不需要随着窗口大小变化而变化。
         * 1 表示字体行列数自适应。即窗口变大，水印字体大小不变，水印行列数变多。
         * 2 表示字体大小自适应。即窗口变大，水印行列数不变，字体变大。
         */
        nCanvasAdaptMode: 0 | 1 | 2;
        /** 行间隔，nCanvasAdaptMode=1 时需要用到。 */
        nRowSpace: number;
        /** 列间隔，nCanvasAdaptMode=1 时需要用到。使用方法规则和 nRowSpace 行间隔一致。 */
        nColSpace: number;
        /** 基准窗口宽，nCanvasAdaptMode=2 时需要用到。
            例: nBaseCanvasWidth=900, pFontParam.pstFontSize.nFontWidth=20
            则字体宽为窗口宽的 20/900。当窗口宽变为 1200 时，字体的宽变
            为 20/900*1200=26。
        */
        nBaseCanvasWidth: number;
        /** 基准窗口高，nCanvasAdaptMode=2 时需要用到。 使用方法和 nBaseCanvasWidth 基准窗口高一致。 */
        nBaseCanvasHeight: number;
    };
}
/**
 * setWaterMark 支持的入参：
 * - `WaterMarkParams`：设置水印（`closeSingleWater: true` 时为清除所有单行水印）；
 * - `null`：清除全部文字水印（全屏平铺 + 单行）；
 * - `"closeSingleWater"`：只清除所有单行水印，不影响全屏平铺水印；
 * - `"closeFillFullScreenWater"`：只清除全屏平铺水印，不影响单行水印。
 */
type SetWaterMarkParam = WaterMarkParams | null | "closeSingleWater" | "closeFillFullScreenWater";

/**
 * 设置图片水印参数
 */
interface WaterMarkImageParams {
    /** 图片二进制数据（必填） */
    imageData: ArrayBuffer | Uint8Array;
    /** 图片类型（必填），例如：'jpeg'、'jpg'、'png'、'bmp'、'webp'、'gif'（gif 自动轮询）、'avif' ， 如果没有内部会根据数据进行判断 */
    imageType?: string;
    /**
     * 图片在视频中的位置，取值范围 [0,1]，左上角是原点。
     * 例如取 (0,1,0,1) 时会覆盖整个视频画面；取值异常（<0 或 >1）则默认显示在 (0,0.1,0,0.1) 的位置。
     */
    rectPos?: {
        fLeft: number;
        fRight: number;
        fTop: number;
        fBottom: number;
    };
    /** 图片透明度，取值范围 [0,1]。0 完全透明，1 完全不透明；取值异常（<0 或 >1）则默认为 1 */
    alpha?: number;
}

interface GlobalBaseTimeParams {
    year: number;
    month: number;
    day: number;
    hour: number;
    min: number;
    sec: number;
    ms: number;
}

type MirrorFlipCommand = 0 | 1 | 2;

type StreamInfoCallBackFn = (info: any) => void;

interface EZopenPlayerOptions extends PlayerOptions {
    logger?: LoggerOptions;
    i18n?: any;
    staticPath?: string;
    width?: number;
    height?: number;
    dpr?: number;
    container?: HTMLElement;
    /** 全屏节点 */
    fullScreenEle?: HTMLElement;
    /** 指定解码类型， v1 软解  v3 包括硬解和多线程 */
    decoderType?: "auto" | "v1" | "v3";
    /** 下载当前原始视频流，用于调试，不能动态设置，结束或销毁播放时自动保存成文件并下载 */
    debugDownloadData?: boolean;
    extraParams?: {
        ezopenParams?: Record<string, any>;
        wsParams?: string | Record<string, any>;
    };
    /** 禁止渲染私有数据, 仅高性能版本支持（因为v1 本身不支持），仅支持初始化时配置 */
    disableRenderPrivateData?: boolean | true;
    decodeEngine?: number | 1;
    /**  WebSocket 重连配置 */
    reconnect?: ReconnectConfig;
    waterMarkParams?: WaterMarkParams[];
    /**
     * 非 HLS 取流的传输方式，默认 "jsdecoder"（现状行为）
     *
     * -  // "auto"：能力允许时竞速探测 WebTransport / jsdecoder，择快者 (不支持)
     * - "webtransport"：强制 WebTransport，不支持或握手失败直接报错，不静默回退
     * - "jsdecoder"：强制 jsdecoder（流服务的 WebSocket 私有协议链路）
     *
     * 选择 "auto" / "webtransport" 时必须同时配置 `webtransport.endpoint`：
     * WT 端口与 WSS 端口不同，不能由取流地址协议替换推导。
     */
    transport?: StreamTransport;
    /** WebTransport 配置，仅 transport 为 "webtransport" 时生效 */
    webtransport?: IWebTransportOptions;
    isLive?: boolean;
    /**
     * 取流失败时是否允许强制切换码流，默认 true（只有显式传 false 才关闭）。
     * 目前仅作用于**预览**遇到错误码 6106 / 5451：当前取的是子码流时自动切到主码流重新取流，
     * 而不是去切备用机房（换机房对该错误无效）。
     *
     * 由 `api/__options.ts` 随 `player._options` 透传给 `@ezuikit/stream-io`，
     * 实际的改写与重取在 io 门面完成（见该包 README「自动切主码流」）。
     */
    forceStreamSwitch?: boolean;
    /** 关闭视频分辨率渲染， 默认 false */
    closeResolutionRender?: boolean;
    /**
     * canvas 最大边限制 [width, height]，默认 [2000, 2000]。
     * 计算 canvas 尺寸后，任一边超出对应最大值时按等比缩放，使两边都不超过最大值，
     * 缩放后任一边不大于 __EZOPEN__CANVAS_MIN_SIZE__(16) 则不设置尺寸。
     */
    canvasMaxSize?: [number, number];
}
declare class EZopenPlayer extends EventEmitter {
    _options: EZopenPlayerOptions | undefined;
    static EVENT_TYPE: {
        initializing: string;
        loadstart: string;
        abort: string;
        waiting: string;
        canplay: string;
        rateChange: string;
        volumeChange: string;
        debug: string;
        error: string;
        videoInfo: string;
        audioInfo: string;
        decoder: string;
        urlChange: string;
        API: {
            play: string;
            pause: string;
            rateChange: string;
            volumeChange: string;
            destroy: string;
            snapshot: string;
            fullscreen: string;
            exitFullscreen: string;
            resize: string;
            seek: string;
            resume: string;
        };
        NETWORK: {
            deviceCapacity: string;
            deviceInfo: string;
            videoFragmentFiles: string;
            error: {
                error: string;
                deviceCapacity: string;
                deviceInfo: string;
                realPlayUrl: string;
                videoFragmentFiles: string;
            };
        };
        SOCKET: {
            autoClose: string;
            openStream: string;
            startPlay: string;
            stopAll: string;
            setPlayRate: string;
            seek: string;
            close: string;
            error: string;
            reconnecting: string;
            reconnectSuccess: string;
            reconnectFailed: string;
            dataTimeout: string;
        };
        CALLBACK: {
            pluginErrorHandler: string;
            getStreamHeaderCallback: string;
            getVideoStreamCallback: string;
            appearFirstFrameCallback: string;
            firstFrameCallback: string;
            averageStreamSuccessCallback: string;
            setRunTimeInfoCallBack: string;
            setAdditionDataCallBack: string;
            openStreamCallback: string;
            stutterDetectedCallback: string;
        };
        FECCorrect: {
            setFEC2DParam: string;
        };
        streamInfoCB: string;
    };
    logger: LoggerCls;
    i18n: I18n__default;
    wasmplayer: typeof JSPlayCtrl;
    /**
     * @deprecated
     * v9.x 中会移除， 请使用 player.on, emit.emit, player.off, player.once, player.removeAllListeners
     */
    event: any;
    url: string;
    initializing: boolean;
    loading: boolean;
    /** 是否在播放中 */
    playing: boolean;
    /** 音量 [0-1] */
    volume: number;
    /** 已经销毁 */
    destroyed: boolean;
    /** 设备能力集 */
    deviceCapacity: Partial<DeviceCapacityRes>;
    deviceInfo: Partial<DeviceInfoRes>;
    /** 当前播放出现的错误 */
    error: object | null;
    /** 服务端接口 */
    service: Service;
    $container: HTMLElement;
    esCanvas: ESCanvas;
    fECCorrect: FECCorrect;
    /**  当前播放时间，单位秒 */
    currentTime: number;
    /** 视频总时长，单位秒 */
    duration: number;
    _oStreamClient: StreamIO__default;
    _aHead: Uint8Array;
    _latestMap: Uint8Array;
    /** @private */
    _detectTimer: any;
    private _wasmDecoderInfo;
    _width: number;
    _height: number;
    _g_port: number | null;
    _secretKey: string;
    _tempPauseDate: number | null;
    _tempPauseTime: string;
    _validateCode: string;
    _playbackRate: number;
    /**
     * 本次暂停是否实际使用了指令级暂停（不断流）(OPENWEB-23975)
     * 指令下发失败会降级为断流暂停，此时为 false。
     * 上层据此决定恢复走 resume 指令还是改写 begin 重新取流，两者必须成对。
     */
    _pauseSignalUsed: boolean;
    /** 视频信息 */
    __videoInfo: any;
    /** 音频信息 */
    __audioInfo: any;
    _waterMarkParams: WaterMarkParams[];
    _waterMarkImageParams: WaterMarkImageParams[];
    _decoderStatus: Partial<WasmDecoderStatue>;
    /** ll-hls 回放时间 */
    _hlsPBOSDTime: Date | null;
    _end: boolean;
    _wss_info: {
        wssUrl: string;
        oParams: {
            playURL: string;
        };
    };
    /**
     * 取流会话状态（由 _openStream 设置）
     *
     * 重试已下沉到 io，这里只承载非重试状态：会话令牌（isStaleClosure 用其引用判流是否被切换）、
     * isIntentionallyClosed（主动关闭标记，stop/pause/destroy 与 SDK 都会读写）、clearAllTimers、streamErrorCode。
     */
    _reconnectState: any;
    __fCallback: Zoom3DCallback;
    __b3DZoom: boolean;
    pluginManager: PluginManager;
    _playerWindow: PlayerWindow;
    /** 存储 hls 片段数据 */
    _bufferList: IBufferItem[];
    _hlsBufferShiftInterval: number | null;
    /**
     * 0: v3-soft  1: v3-hard  2:v1-soft
     */
    private _decodeEngine;
    /**
     * 首帧已经显示
     */
    firstFrameDisplayed: boolean;
    constructor(options: EZopenPlayerOptions);
    get width(): number;
    get height(): number;
    /** 播放速度 */
    get playbackRate(): number;
    get decodeEngine(): 0 | 1 | 2;
    /**
     * 不允许外部设置
     * 0: v3-soft 1: v3-hard 2:v1-soft
     */
    set decodeEngine(decodeEngine: 0 | 1 | 2);
    private _playerInit;
    /**
     * @description 播放
     * @param options
     * @returns
     */
    play(options?: Partial<Pick<EZopenPlayerOptions, "url" | "accessToken">>): Promise<unknown>;
    _wss_play(szUrl: string, oParams?: {
        playURL: string;
    }): Promise<unknown>;
    /**
     * 暂停播放
     * @param {boolean=} bool 是否完全停止（走 stop()）
     * @param {boolean=} useSignal 是否使用指令级暂停（不断流），由上层按设备能力集决定 (OPENWEB-23975)
     * @returns
     */
    pause(bool?: boolean, useSignal?: boolean): Promise<unknown>;
    /**
     * 恢复
     * @param time
     * @returns
     */
    resume(time: string): Promise<unknown>;
    /**
     * @description 销毁并断流
     * @returns
     */
    destroy(): Promise<void>;
    /**
     * @private
     */
    _destroyed(): void;
    stop(flag?: boolean | number): Promise<unknown>;
    /**
     * @description 截图
     * @param {string} name 文件名 默认时间戳（new Date().getTime()）
     * @param {"jpeg"} fmt 图片格式  只支持 jpeg
     * @param {"base64"} type 文件格式 默认base64
     * @param {boolean} download 是否直接下载 默认不直接下载
     * @param {boolean} canvas 是否使用 canvas
     * @returns 返回base64字符
     */
    snapshot(name?: string, fmt?: SnapshotFmt, type?: "base64", download?: boolean, canvas?: boolean): Promise<IResult<{
        fileName?: string | undefined;
        base64?: string | undefined;
    } | null>>;
    /**
     * @description 通过canvas截图
     * @param {string} name 文件名 默认时间戳(new Date().getTime())
     * @param {"jpeg"} fmt 图片格式  只支持 jpeg
     * @param {number} quality 图片质量， 默认 0.7
     * @param {boolean} download 是否直接下载 默认不直接下载 false
     * @returns 返回base64字符
     */
    snapshotByCanvas(name?: string, fmt?: SnapshotFmt, quality?: number, download?: boolean): Promise<IResult<{
        fileName?: string | undefined;
        base64?: string | undefined;
    } | null>>;
    /**
     * 重新调整播放器窗口大小
     *
     * Adjust the player window size
     * @param {number | string} width 宽度（number 类型默认px, 支持字符串大小 "100%" | "50vw"）
     * @param {number | string} height 高度（number 类型默认px, 支持字符串大小 "100%" | "50vh"）
     * @since 0.0.1
     * @example
     * ```ts
     * player.resize(600, 400) // 600px * 400px
     * theme.resize("600px", "400px") // 600px * 400px
     * theme.resize("50%", "1vh")
     * theme.resize("2em", "2rem")
     * // 事件监听 event, 这里是具体的宽高（单位px）
     * theme.on(Theme.EVENTS.resize, (width: number, height: number) => {})
     * ```
     * @returns {void}
     */
    resize(width?: number | string, height?: number | string): Promise<{
        width: number;
        height: number;
    }>;
    /**
     * 设置音量
     * @param {number} volume 音量[0-1]， 0：表示静音
     * @returns {0 | 1} 1 成功 0 失败
     */
    setVolume(volume: number): number;
    /**
     * @description 插件管理
     * @param plugin 插件
     */
    use(plugin: typeof PlayerPluginRecord): void;
    /**
     *
     * @param {Object} type 矫正类型  参考 src/ezopen/constants.js
     * @param {string=} ids 如果分屏矫正，需要传入分屏canvas的id字符串列表 如 canvas1,canvas2,canvas3
     * @returns {Array<{code: number, msg: string, port: number, id: string}>} // code= 0 成功， -1 失败
     * @returns
     */
    setFECCorrectType(type: any, ids?: string): Promise<unknown>;
    /**
     * @description 设置 2D 鱼眼矫正旋转参数
     * @param {number} fishSubPort 鱼眼端口 主屏默认为 0
     * @param {Object} param2d
     */
    setFEC2DParam(fishSubPort: number, param2d: object): any;
    /**
     * @description 设置 3D 矫正视角参数
     * @param {object} param
     * @returns {Promise<boolean>}  true: 成功  false: 失败  undefined: 不支持
     */
    setFEC3DViewParam(param: object): Promise<boolean>;
    /**
     * @description  获取 3D 矫正视角参数
     * @param {object} param
     * @returns {Promise<object>}
     */
    get3DViewParam(param: object): Promise<unknown>;
    /**
     * 设置封面
     * @deprecated
     * @param {string} poster 封面封面地址
     * @returns {void}
     */
    setPoster(poster: string): void;
    /**
     * 设置播放速度 (动态设置倍速画面效果有延时)
     * @param {0.5 | 1 | 2 | 4 | 8 | 16 | 32} rate 倍速 需要是2的倍数， 不然不支持
     * @param {boolean} sendCmd  是否发送取倍速流指令， 默认取
     */
    setPlaybackRate(rate: number, sendCmd?: boolean): void;
    /**
     * @description seek 新的位置 需要设备支持
     * @param {string} startTime 开始时间 YYYYMMDDThhmmssZ
     * @param {string} stopTime 结束时间 YYYYMMDDThhmmssZ
     * @returns {Promise<void>}
     */
    seek(startTime: string, stopTime: string): Promise<void>;
    private _setOptions;
    /**
     * @description 开启3D定位 依赖能力集[ort_zoomOut_maxTime]
     * @param cb
     * @returns
     */
    enable3DZoom(cb: Zoom3DCallback): 0 | -1;
    /**
     * @description 关闭3D定位 依赖能力集[ort_zoomOut_maxTime]
     * @returns
     */
    disable3DZoom(): number;
    /**
     * @description 获取当前osd (时间戳), 当获取失败返回 0
     * @returns {number}
     */
    getOSDTime(): number;
    /**
     * @description 获取帧信息，当获帧接口失败，返回空对象, 软解部分信息没有
     * @returns {IFrameInfo}
     */
    getFrameInfo(): IFrameInfo;
    /**
     * @description 设置播放视频区域 （仅视频不是画布）
     * @deprecated
     * @param {number} left 视频展示区域 x轴开始位置
     * @param {number} right 视频展示区域 x轴结束位置
     * @param {number} top 视频展示区域 y轴开始位置
     * @param {number} bottom 视频展示区域 y轴结束位置
     * @param {boolean} flag
     * @param {boolean} isFullscreen 当页面旋转 90° 时 需要宽高互换 需要 设置为true
     * @returns {boolean}
     */
    setDisplayRegion(left: number, right: number, top: number, bottom: number, flag?: boolean, isFullscreen?: boolean): boolean;
    /**
     * @description 设置解密密钥 （如果在封装时设置了密钥，那么在播放之前需要调用该接口设置密钥才能正常解码。）
     * @param secretKey 密钥
     * @returns {number} 1 成功  0 失败
     */
    setSecretKey(secretKey: string): any;
    /**
     *
     * @returns
     */
    getOptions(): EZopenPlayerOptions | undefined;
    /**
     * @description 切换调试日志等级
     * @param {LoggerOptions} loggerOptions 日志等级
     * @returns {void}
     */
    setLogger(options: LoggerOptions): void;
    /** @since 8.1.9 */
    static version: string;
    /**
     * @description 获取版本号
     * @returns
     */
    getVersion(): {
        version: string;
        decoder: string;
        decoderVersion: any;
    };
    /**
     * @description 设置水印
     * @param {SetWaterMarkParam} params
     * @returns {Promise<any>}
     */
    setWaterMark(params: SetWaterMarkParam): Promise<unknown>;
    /**
     * @description 设置图片水印，传 null 关闭
     * @param {WaterMarkImageParams | null} params
     * @returns {Promise<any>}
     */
    setWaterMarkImage(params: WaterMarkImageParams | null): Promise<unknown>;
    /**
     * @description 设置抗锯齿开关
     */
    setAntialias(flag: 0 | 1 | 2): any;
    /**
     * @description 设置全局基准时间戳
     * @param {GlobalBaseTimeParams} params
     * @returns {number}
     */
    setGlobalBaseTime(params: GlobalBaseTimeParams): any;
    /**
     * @description 镜像翻转 (需要设备本身支持， 可以重能力集中获取)
     * @link https://open.ys7.com/help/59?h=%E9%95%9C%E5%83%8F%E7%BF%BB%E8%BD%AC#device_ptz-api3
     * @param {0 | 1 | 2} command  0-上下, 1-左右, 2-中心
     *
     * @returns {Promise}
     */
    setMirrorFlip(command: MirrorFlipCommand): Promise<_ezuikit_utils_service_dist_types_fetch.Response<any, undefined>>;
    /**
     * @description 设置流信息回调类型
     * @param {0 | 1} type 回调类型  1 可能只会触发一两次（一般是两次）， 0：才会每帧都触发, 从 0 切到 1 是 不会回调
     * @param { StreamInfoCallBackFn } cb 回调函数
     * @since 8.1.9
     * @returns {void}
     */
    setStreamInfoCallBackType(type: 0 | 1, cb?: StreamInfoCallBackFn): void;
    _addEventListener(): void;
    get urlInfo(): Partial<EzopenURL>;
    /**
     * 是否是 hls 直播， 优先使用用户传的值， 如果你没有传值（boolean），则根据 m3u8 的解析结果进行判断
     * @returns {boolean}
     */
    get isLive(): boolean;
    /**
     * 播放地址是 hls
     */
    get isHls(): boolean;
    /**
     * 播放地址是萤石的 ll-hls 回放
     */
    get isLLHLSPB(): boolean;
    /**
     * 片段列表
     */
    get segments(): any;
    get end(): boolean;
}

declare class JSPlugin {
    constructor(props: any);
    iWidth: any;
    iHeight: any;
    player: EZopenPlayer;
    i18n: I18n.default;
    downloadRecord: any;
    _recordPlugin: any;
    nWidth: number;
    nHeight: number;
    oStreamClient: StreamIO.default;
    g_port: number;
    get isHls(): boolean;
    get isLive(): boolean;
    set playURL(url: string);
    get playURL(): string;
    set FECSplitIds(ids: string | undefined);
    get FECSplitIds(): string | undefined;
    set correctType(type: any);
    get correctType(): any;
    _initEventCallback(): void;
    JSPlayM4_SetDecodeEngine(useHard: any): void;
    useHard: any;
    /**
     *
     * @param {*} szUrl  "示例：wss://jsdecoder-aeye.hwwt2.com:443"
     * @param {*} oParams  "示例： {playURL: "/live?dev=F99467170&chn=9&stream=1&ssn=ot.9oovv27v00lck3ft0krfw61n8ugr4j5b-1ao1cqq1fm-1od8d0d-h1lnhi0w0&auth=1&biz=4&cln=100"}"
     * @returns
     */
    JS_Play(szUrl?: any, oParams?: any): Promise<unknown>;
    JS_SetSecretKey(iWndNum: any, secretKey: any): void;
    /**
     * @description 设置解密密钥
     * @param {string} secretKey 解密密钥
     * @returns {code} 0:成功，非0：错误码
     */
    JS_SetSecretKey(secretKey: string): code;
    secretKey: any;
    JS_OpenSound(): number;
    JS_CloseSound(): number;
    /**
     * @synopsis 打开3D放大
     *
     * @param {function} fCallback 回调函数
     *
     * @returns {none} 无
     */
    JS_Enable3DZoom(iWin: any, fCallback: Function): none;
    JSPlayM4_SetDisplayRegion(left: any, right: any, top: any, bottom: any): void;
    /**
     * @synopsis 关闭3D放大
     *
     * @returns {none} 无
     */
    JS_Disable3DZoom(): none;
    JS_StartSave(fileName: string | undefined, stopCallback: any, options: any): any;
    JS_StopSave(download?: boolean): any;
    _JSPlayM4_GetFrameInfo(): IFrameInfo;
    _JSPlayM4_SetDisplayRegion(left: any, right: any, top: any, bottom: any, flag: boolean | undefined, isFullScreen: any): boolean;
    JS_CapturePicture(port: any, fileName: any, format: any, callback: any, download: any, canvas: any): Promise<any>;
    JS_GetOSDTime(): Promise<number>;
    JS_Resize(width: any, height: any): void;
    JS_GetSDKVersion(): any;
    JS_Stop(flag: any): Promise<unknown>;
    JS_DestroyWorker(): Promise<void>;
    JS_Speed(nextRate: any): void;
    JS_Seek(iWndNum: any, szStartTime: any, szStopTime: any): Promise<void>;
    /**
     * @synopsis 暂停
     *
     * @param {number} iWndNum 窗口号
     * @param {boolean=} date 是否完全停止（走 stop()）
     * @param {boolean=} useSignal 是否使用指令级暂停（不断流），由上层按设备能力集决定 (OPENWEB-23975)
     *
     * @returns {none} 无
     */
    JS_Pause(iWndNum: number, date?: boolean | undefined, useSignal?: boolean | undefined): none;
    /**
     * @synopsis 恢复
     *
     * @param {number} iWndNum 窗口号
     *
     * @returns {none} 无
     */
    JS_Resume(resumeTime: any): none;
    /**
     * @description
     * @param {Object} type 矫正类型  参考 src/ezopen/constants.js
     * @param {string} ids 如果分屏矫正，需要传入分屏canvas的id字符串列表 如 canvas1,canvas2,canvas3
     * @returns {Array<{code: number, msg: string, port: number, id: string}>} // code= 0 成功， -1 失败
     */
    JS_FECCorrectType(type: any, ids: string): Array<{
        code: number;
        msg: string;
        port: number;
        id: string;
    }>;
    /**
     * @description 设置 2D 鱼眼矫正旋转参数
     * @param {number} fishSubPort 鱼眼端口 主屏默认为 0
     * @param {Object} param2d
     */
    JS_FECSetParam2D(fishSubPort: number, param2d: any): any;
    /**
     * @description 设置 3D 矫正视角参数
     * @param {FECViewParam} param
     * @returns {Promise<boolean>}  true: 成功  false: 失败  undefined: 不支持
     */
    FEC_Set3DViewParam(param: FECViewParam): Promise<boolean>;
    /**
     * @description  获取 3D 矫正视角参数
     * @param {FECGetViewParam} param
     * @returns {Promise<object>}
     */
    FEC_Get3DViewParam(param: FECGetViewParam): Promise<object>;
    /**
     * @description 开启水印
     * @param {object} params 开启水印参数
     * fontString：文本信息（必填）
     * startPos：文本位置
     * fontColor：字体颜色
     * fontSize：字体大小
     * fontRotate：字体旋转角度
     * fontFamily：字体
     * @returns {Promise<object>}
     */
    JS_SetWaterMarkFont(params: object): Promise<object>;
    /**
     * @description 设置图片水印，传 null 关闭
     * @param {object | null} params
     * imageData：图片二进制数据（必填）
     * imageType：图片类型（必填）
     * rectPos：图片位置 { fLeft, fRight, fTop, fBottom }，取值 [0,1]
     * alpha：透明度 [0,1]
     * @returns {Promise<object>}
     */
    JS_SetWaterMarkImage(params: object | null): Promise<object>;
    /**
     * @description 设置全局时间戳
     * @param {number} year, month, day, hour, min, sec, ms：年/月/日/时/分/秒/毫秒
     * @returns {code} 0:成功，非0：错误码
     */
    JS_SetGlobalBaseTime(params: any): code;
    /**
     * @description 设置抗锯齿
     * @param {0 | 1} flag 抗锯齿开关
     * @returns {code} 0:成功，非0：错误码
     */
    JS_SetAntialias(flag: 0 | 1): code;
}

export { JSPlugin as default };
