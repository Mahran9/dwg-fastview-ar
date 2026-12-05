import * as mod_0_agentTools from "./utils/agentTools";
import * as mod_1_arabicCadFont from "./utils/arabicCadFont";
import * as mod_2_assistantContext from "./utils/assistantContext";
import * as mod_3_auditLog from "./utils/auditLog";
import * as mod_4_barPacking from "./utils/barPacking";
import * as mod_5_boqExporter from "./utils/boqExporter";
import * as mod_6_cladding from "./utils/cladding";
import * as mod_7_csiModel from "./utils/csiModel";
import * as mod_8_drawingTakeoff from "./utils/drawingTakeoff";
import * as mod_9_dwgConvert from "./utils/dwgConvert";
import * as mod_10_dwgReader from "./utils/dwgReader";
import * as mod_11_dxfDecode from "./utils/dxfDecode";
import * as mod_12_dxfGeometry from "./utils/dxfGeometry";
import * as mod_13_dxfParser from "./utils/dxfParser";
import * as mod_14_executionOrder from "./utils/executionOrder";
import * as mod_15_imageUtils from "./utils/imageUtils";
import * as mod_16_importFile from "./utils/importFile";
import * as mod_17_labelledMembers from "./utils/labelledMembers";
import * as mod_18_lazyImport from "./utils/lazyImport";
import * as mod_19_localAgent from "./utils/localAgent";
import * as mod_20_markedSections from "./utils/markedSections";
import * as mod_21_markups from "./utils/markups";
import * as mod_22_newProject from "./utils/newProject";
import * as mod_23_ocrLabels from "./utils/ocrLabels";
import * as mod_24_ocrTokens from "./utils/ocrTokens";
import * as mod_25_paperColor from "./utils/paperColor";
import * as mod_26_parallelLines from "./utils/parallelLines";
import * as mod_27_pdfPlan from "./utils/pdfPlan";
import * as mod_28_pdfProcessor from "./utils/pdfProcessor";
import * as mod_29_pdfText from "./utils/pdfText";
import * as mod_30_pdfVector from "./utils/pdfVector";
import * as mod_31_priceBook from "./utils/priceBook";
import * as mod_32_projectExecution from "./utils/projectExecution";
import * as mod_33_projectQuotation from "./utils/projectQuotation";
import * as mod_34_projectStorage from "./utils/projectStorage";
import * as mod_35_purlinLines from "./utils/purlinLines";
import * as mod_36_quotation from "./utils/quotation";
import * as mod_37_saveFile from "./utils/saveFile";
import * as mod_38_sheetCodes from "./utils/sheetCodes";
import * as mod_39_sheetGeometry from "./utils/sheetGeometry";
import * as mod_40_sheetScale from "./utils/sheetScale";
import * as mod_41_smartTakeoff from "./utils/smartTakeoff";
import * as mod_42_snap from "./utils/snap";
import * as mod_43_standardTable from "./utils/standardTable";
import * as mod_44_steelCatalog from "./utils/steelCatalog";
import * as mod_45_steelWeights from "./utils/steelWeights";
import * as mod_46_strokeOcr from "./utils/strokeOcr";
import * as mod_47_strokeText from "./utils/strokeText";
import * as mod_48_tablePricing from "./utils/tablePricing";
import * as mod_49_titleBlock from "./utils/titleBlock";
import * as mod_50_viewerExport from "./utils/viewerExport";
import * as mod_51_viewerSheet from "./utils/viewerSheet";
import * as mod_52_visualAnalyzer from "./utils/visualAnalyzer";
import * as mod_53_visualSearchEngine from "./utils/visualSearchEngine";
import * as mod_54_xlsxWriter from "./utils/xlsxWriter";

export const CLAUDE_MERGED_MODULES: Record<string, any> = {
  "agentTools": mod_0_agentTools,
  "arabicCadFont": mod_1_arabicCadFont,
  "assistantContext": mod_2_assistantContext,
  "auditLog": mod_3_auditLog,
  "barPacking": mod_4_barPacking,
  "boqExporter": mod_5_boqExporter,
  "cladding": mod_6_cladding,
  "csiModel": mod_7_csiModel,
  "drawingTakeoff": mod_8_drawingTakeoff,
  "dwgConvert": mod_9_dwgConvert,
  "dwgReader": mod_10_dwgReader,
  "dxfDecode": mod_11_dxfDecode,
  "dxfGeometry": mod_12_dxfGeometry,
  "dxfParser": mod_13_dxfParser,
  "executionOrder": mod_14_executionOrder,
  "imageUtils": mod_15_imageUtils,
  "importFile": mod_16_importFile,
  "labelledMembers": mod_17_labelledMembers,
  "lazyImport": mod_18_lazyImport,
  "localAgent": mod_19_localAgent,
  "markedSections": mod_20_markedSections,
  "markups": mod_21_markups,
  "newProject": mod_22_newProject,
  "ocrLabels": mod_23_ocrLabels,
  "ocrTokens": mod_24_ocrTokens,
  "paperColor": mod_25_paperColor,
  "parallelLines": mod_26_parallelLines,
  "pdfPlan": mod_27_pdfPlan,
  "pdfProcessor": mod_28_pdfProcessor,
  "pdfText": mod_29_pdfText,
  "pdfVector": mod_30_pdfVector,
  "priceBook": mod_31_priceBook,
  "projectExecution": mod_32_projectExecution,
  "projectQuotation": mod_33_projectQuotation,
  "projectStorage": mod_34_projectStorage,
  "purlinLines": mod_35_purlinLines,
  "quotation": mod_36_quotation,
  "saveFile": mod_37_saveFile,
  "sheetCodes": mod_38_sheetCodes,
  "sheetGeometry": mod_39_sheetGeometry,
  "sheetScale": mod_40_sheetScale,
  "smartTakeoff": mod_41_smartTakeoff,
  "snap": mod_42_snap,
  "standardTable": mod_43_standardTable,
  "steelCatalog": mod_44_steelCatalog,
  "steelWeights": mod_45_steelWeights,
  "strokeOcr": mod_46_strokeOcr,
  "strokeText": mod_47_strokeText,
  "tablePricing": mod_48_tablePricing,
  "titleBlock": mod_49_titleBlock,
  "viewerExport": mod_50_viewerExport,
  "viewerSheet": mod_51_viewerSheet,
  "visualAnalyzer": mod_52_visualAnalyzer,
  "visualSearchEngine": mod_53_visualSearchEngine,
  "xlsxWriter": mod_54_xlsxWriter,
};

export function listMergedTools() {
  return Object.entries(CLAUDE_MERGED_MODULES).map(([moduleName, mod]) => ({
    moduleName,
    exports: Object.keys(mod || {})
  }));
}

export function getMergedModule<T = any>(name: string): T | undefined {
  return CLAUDE_MERGED_MODULES[name] as T | undefined;
}