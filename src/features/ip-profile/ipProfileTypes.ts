export type GeoSourceId = "ipinfo" | "ipwhois" | "ipapi" | "maxmind";

/** 地理位置四字段:国家码、国家、地区、城市;单源读数与多源合并结果共用。 */
export interface GeoPlace {
  countryCode: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
}

export interface GeoReading extends GeoPlace {
  source: GeoSourceId;
}

/** 已宣告前缀三字段:覆盖该地址的前缀、是否已宣告、所属 RIR;RIPE 解析结果与画像共用。 */
export interface AnnouncedPrefix {
  /** 覆盖该地址的宣告前缀。 */
  prefix: string | null;
  announced: boolean | null;
  rir: string | null;
}
