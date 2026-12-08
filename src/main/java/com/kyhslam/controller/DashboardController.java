package com.kyhslam.controller;

import com.kyhslam.domain.PlanCDash;
import com.kyhslam.domain.ProductPlanC;
import com.kyhslam.dto.PartInfoDTO;
import com.kyhslam.repository.DashboardRepository;
import com.kyhslam.service.PartPublicationService;
import com.kyhslam.service.PlanCService;
import com.kyhslam.util.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Description;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.*;

import java.lang.reflect.Array;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

@Controller
@RequiredArgsConstructor
@RequestMapping("/dashboard")
@Slf4j
public class DashboardController {

    private final PartPublicationService partPublicationService;
    private final DashboardRepository dashboardRepository;

    private final PlanCService planCService;


    //PLAN-C Dashboard
    @GetMapping("/planDashboard")
    public String searchPriceReductionRate() {
        return "thymeleaf/planDashboard";
    }

    /*@GetMapping("/planDashboardPop")
    public String planDashboardPop(String brand, String partNo, String month) {
        //return "thymeleaf/planDashboardPop";
        return "partPublic/searchPriceReductionDatePop";
    }*/

    @GetMapping("/searchPriceReductionDatePop")
    public String searchPriceReductionDatePop(String brand, String partNo, String month) {
        return "partPublic/searchPriceReductionDatePop";
    }

    @Description("현 집계중인 자재 리스트")
    @CrossOrigin
    @GetMapping("/searchPlanPartView")
    public String searchPlanPartView(String brand, String partNo, String month) {
        return "partPublic/searchPlanPartView";
    }


    //findProductByBatchDate_v3
    @PostMapping("/findProductByBatchDate_v3")
    @ResponseBody
    @CrossOrigin
    public List<ProductPlanC> findProductByBatchDate_v3(String brand, String partNo, String month) {
        System.out.println("findProductByBatchDate_v3 = " + brand);
        LocalDate now = LocalDate.now();
        //String todayVal = DateUtil.getYesterdayDate();
        String todayVal = DateUtil.getTodayDate();
        log.info("brand={}", brand);
        log.info("month={}", month);
        log.info("partNo={}", partNo);

        List<ProductPlanC> result = new ArrayList<>();

        result = planCService.findProductByBatchDate_v3(todayVal, partNo, brand, month);
        //List<PlanCDash> result =  planCService.findPlanDashAsBrand(todayVal, brand);
        log.info("result={}", result.size());
        return result;
    }

    @PostMapping("/findPlanDashAsBrand")
    @ResponseBody
    @CrossOrigin
    public List<PlanCDash> findPlanDashAsBrand(String brand, String partName) {
        System.out.println("brand = " + brand);
        LocalDate now = LocalDate.now();
        //String todayVal = DateUtil.getYesterdayDate();
        String todayVal = DateUtil.getTodayDate();
        log.info("brand={}", brand);
        log.info("partName={}", partName);
        log.info("todayVal={}", todayVal);

        List<PlanCDash> result = new ArrayList<>();


        if("COMMON".equals(brand)){
            result = planCService.findPlanDashAsPartName(todayVal, "SUBWEIGHT");
        } else if(brand != null & !"".equals(brand) && partName != null && !"".equals(partName) ){
            result =  planCService.findPlanDashAsBrand(todayVal, brand, partName);
        } else {
            result =  planCService.findPlanDashAsBrand(todayVal, brand);
        }

        //List<PlanCDash> result =  planCService.findPlanDashAsBrand(todayVal, brand);
        log.info("result={}", result.size());
        return result;
    }

    //https://10.225.80.35:8070/dashboard/dashboardSchdule
    @GetMapping("/dashboardSchdule")
    //@CrossOrigin(origins = "*")
    @ResponseBody
    public String dashboardSchdule(Model model) {

        long startTime = System.currentTimeMillis();

        partPublicationService.deletePublic();
        partPublicationService.deletePublicData();

        ArrayList<String> cpMRL_5 = new ArrayList<String>();
        ArrayList<String> cpMRL_9 = new ArrayList<String>();
        ArrayList<String> cpMRL_14 = new ArrayList<String>();
        ArrayList<String> cpMRL_17 = new ArrayList<String>();

        ArrayList<String> cpMR_5_5 = new ArrayList<String>();
        ArrayList<String> cpMR_9 = new ArrayList<String>();
        ArrayList<String> cpMR_14 = new ArrayList<String>();
        ArrayList<String> cpMR_17_5 = new ArrayList<String>();

        ArrayList<String> carboxList = new ArrayList<String>(); //CAT TOP BOX
        ArrayList<String> tmBeltList = new ArrayList<String>(); //TM(BELT)
        ArrayList<String> tmRopeList = new ArrayList<String>();



        ArrayList<String> lampHOISTList = new ArrayList<String>();
        ArrayList<String> lampOVERList = new ArrayList<String>();
        ArrayList<String> lampPITList = new ArrayList<String>();
        ArrayList<String> lampCARTOPList = new ArrayList<String>();

        ArrayList<String> govList = new ArrayList<String>(); // GOV
        ArrayList<String> pitList = new ArrayList<String>();

        ArrayList<String> hpbTOPList = new ArrayList<String>();
        ArrayList<String> hpbMIDList = new ArrayList<String>();
        ArrayList<String> hpbBOTList = new ArrayList<String>();

        ArrayList<String> hipSJ21TOPList = new ArrayList<String>();
        ArrayList<String> hipSJ21MIDList = new ArrayList<String>();
        ArrayList<String> hipSJ21BOTList = new ArrayList<String>();

        //ArrayList<String> hip700List = new ArrayList<String>();

        ArrayList<String> opb_D521AG = new ArrayList<String>();
        ArrayList<String> opb_S521A = new ArrayList<String>();




        HashMap<String,Object> initMap = DashboardCommonUtil.initPartPublicData();


        cpMRL_5 = (ArrayList<String>) initMap.get("cpMRL_5");
        cpMRL_9 = (ArrayList<String>) initMap.get("cpMRL_9");
        cpMRL_14 = (ArrayList<String>) initMap.get("cpMRL_14");
        cpMRL_17 = (ArrayList<String>) initMap.get("cpMRL_17");

        cpMR_5_5 = (ArrayList<String>) initMap.get("cpMR_5_5");
        cpMR_9 = (ArrayList<String>) initMap.get("cpMR_9");
        cpMR_14 = (ArrayList<String>) initMap.get("cpMR_14");
        cpMR_17_5 = (ArrayList<String>) initMap.get("cpMR_17_5");

        carboxList = (ArrayList<String>) initMap.get("CARTOP");
        tmBeltList = (ArrayList<String>) initMap.get("TM");
        tmRopeList = (ArrayList<String>) initMap.get("TMRope");

        lampHOISTList = (ArrayList<String>) initMap.get("lampHOISTList");
        lampOVERList = (ArrayList<String>) initMap.get("lampOVERList");
        lampPITList = (ArrayList<String>) initMap.get("lampPITList");
        lampCARTOPList = (ArrayList<String>) initMap.get("lampCARTOPList");

        govList = (ArrayList<String>) initMap.get("GOV");
        pitList = (ArrayList<String>) initMap.get("PIT");

        hpbTOPList = (ArrayList<String>) initMap.get("hpbTOPList");
        hpbMIDList = (ArrayList<String>) initMap.get("hpbMIDList");
        hpbBOTList = (ArrayList<String>) initMap.get("hpbBOTList");

        hipSJ21TOPList = (ArrayList<String>) initMap.get("hipSJ21TOPList");
        hipSJ21MIDList = (ArrayList<String>) initMap.get("hipSJ21MIDList");
        hipSJ21BOTList = (ArrayList<String>) initMap.get("hipSJ21BOTList");

        //hip700List = (ArrayList<String>) initMap.get("HIP700");

        opb_D521AG = (ArrayList<String>) initMap.get("opb_D521AG");
        opb_S521A = (ArrayList<String>) initMap.get("opb_S521A");



        String PARTNO = "";


        //cpMRL_5
        PARTNO = "";
        for(int i=0; i < cpMRL_5.size(); i++) {
            PARTNO += cpMRL_5.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "cpMRL_5", "20240501", "20251231");

        //cpMRL_5
        PARTNO = "";
        for(int i=0; i < cpMRL_9.size(); i++) {
            PARTNO += cpMRL_9.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "cpMRL_9", "20240501", "20251231");

        //cpMRL_14
        PARTNO = "";
        for(int i=0; i < cpMRL_14.size(); i++) {
            PARTNO += cpMRL_14.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "cpMRL_14", "20240501", "20251231");

        //cpMRL_17
        PARTNO = "";
        for(int i=0; i < cpMRL_17.size(); i++) {
            PARTNO += cpMRL_17.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "cpMRL_17", "20240501", "20251231");

        //cpMR_5_5
        PARTNO = "";
        for(int i=0; i < cpMR_5_5.size(); i++) {
            PARTNO += cpMR_5_5.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "cpMR_5_5", "20240501", "20251231");

        //cpMR_9
        PARTNO = "";
        for(int i=0; i < cpMR_9.size(); i++) {
            PARTNO += cpMR_9.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "cpMR_9", "20240501", "20251231");

        //cpMR_14
        PARTNO = "";
        for(int i=0; i < cpMR_14.size(); i++) {
            PARTNO += cpMR_14.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "cpMR_14", "20240501", "20251231");

        //cpMR_17_5
        PARTNO = "";
        for(int i=0; i < cpMR_17_5.size(); i++) {
            PARTNO += cpMR_17_5.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "cpMR_17_5", "20240501", "20251231");

        //TM(Belt Type)
        PARTNO = "";
        for(int i=0; i < tmBeltList.size(); i++) {
            PARTNO += tmBeltList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "TM", "20240501", "20251231");

        //TM(Rope)
        PARTNO = "";
        for(int i=0; i < tmRopeList.size(); i++) {
            PARTNO += tmRopeList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "TMRope", "20240501", "20251231");

        //CAT TOP BOX
        PARTNO = "";
        for(int i=0; i < carboxList.size(); i++) {
            PARTNO += carboxList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "CARTOPBOX", "20240501", "20251231");

        //GOV
        PARTNO = "";
        for(int i=0; i < govList.size(); i++) {
            PARTNO += govList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "GOV", "20240501", "20251231");


        //LAMP
        PARTNO = "";
        for(int i=0; i < lampOVERList.size(); i++) {
            PARTNO += lampOVERList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "LAMP_OVER", "20240501", "20251231");

        PARTNO = "";
        for(int i=0; i < lampPITList.size(); i++) {
            PARTNO += lampPITList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "LAMP_PIT", "20240501", "20251231");


        PARTNO = "";
        for(int i=0; i < lampCARTOPList.size(); i++) {
            PARTNO += lampCARTOPList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "LAMP_CARTOP", "20240501", "20251231");


        PARTNO = "";
        for(int i=0; i < lampHOISTList.size(); i++) {
            PARTNO += lampHOISTList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "LAMP_HOIST", "20240501", "20251231");


        //HPB
        PARTNO = "";
        for(int i=0; i < hpbTOPList.size(); i++) {
            PARTNO += hpbTOPList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPB_TOP", "20240501", "20251231");

        PARTNO = "";
        for(int i=0; i < hpbMIDList.size(); i++) {
            PARTNO += hpbMIDList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPB_MID", "20240501", "20251231");


        PARTNO = "";
        for(int i=0; i < hpbBOTList.size(); i++) {
            PARTNO += hpbBOTList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPB_BOT", "20240501", "20251231");

        //HIP
        PARTNO = "";
        for(int i=0; i < hipSJ21TOPList.size(); i++) {
            PARTNO += hipSJ21TOPList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HIP_TOP", "20240501", "20251231");

        PARTNO = "";
        for(int i=0; i < hipSJ21MIDList.size(); i++) {
            PARTNO += hipSJ21MIDList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HIP_MID", "20240501", "20251231");

        PARTNO = "";
        for(int i=0; i < hipSJ21BOTList.size(); i++) {
            PARTNO += hipSJ21BOTList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HIP_BOT", "20240501", "20251231");

        //PIT
        PARTNO = "";
        for(int i=0; i < pitList.size(); i++) {
            PARTNO += pitList.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "PIT", "20241007", "20251231");

        //HIP700
        PARTNO = "";
        ArrayList<String> HPI_S700 = DashboardHPI.HPI_S700();
        for(int i=0; i < HPI_S700.size(); i++) {
            PARTNO += HPI_S700.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPI_S700", "20240501", "20251231");

        //HPI_SC
        PARTNO = "";
        ArrayList<String> HPI_SC = DashboardHPI.HPI_SC();
        for(int i=0; i < HPI_SC.size(); i++) {
            PARTNO += HPI_SC.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPI_SC", "20240501", "20251231");


        //OPB(D521AG)
        PARTNO = "";
        for(int i=0; i < opb_D521AG.size(); i++) {
            PARTNO += opb_D521AG.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "OPB_D521AG", "20240501", "20251231");

        //OPB(S521A)
        PARTNO = "";
        for(int i=0; i < opb_S521A.size(); i++) {
            PARTNO += opb_S521A.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "OPB_S521A", "20240501", "20251231");


        //HPB(K21,TOP)
        ArrayList<String> HPB_K21_TOP = (ArrayList<String>) initMap.get("HPB_K21_TOP");
        PARTNO = "";
        for(int i=0; i < HPB_K21_TOP.size(); i++) {
            PARTNO += HPB_K21_TOP.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPB_K21_TOP", "20240501", "20251231");

        //HPB(K21,MID)
        ArrayList<String> HPB_K21_MID = (ArrayList<String>) initMap.get("HPB_K21_MID");
        PARTNO = "";
        for(int i=0; i < HPB_K21_MID.size(); i++) {
            PARTNO += HPB_K21_MID.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPB_K21_MID", "20240501", "20251231");

        //HPB(K21,BOT)
        ArrayList<String> HPB_K21_BOT = (ArrayList<String>) initMap.get("HPB_K21_BOT");
        PARTNO = "";
        for(int i=0; i < HPB_K21_BOT.size(); i++) {
            PARTNO += HPB_K21_BOT.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPB_K21_BOT", "20240501", "20251231");

        //HPB(K21A,TOP)
        ArrayList<String> HPB_K21A_TOP = (ArrayList<String>) initMap.get("HPB_K21A_TOP");
        PARTNO = "";
        for(int i=0; i < HPB_K21A_TOP.size(); i++) {
            PARTNO += HPB_K21A_TOP.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPB_K21A_TOP", "20240501", "20251231");

        //HPB(K21A,MID)
        ArrayList<String> HPB_K21A_MID = (ArrayList<String>) initMap.get("HPB_K21A_MID");
        PARTNO = "";
        for(int i=0; i < HPB_K21A_MID.size(); i++) {
            PARTNO += HPB_K21A_MID.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPB_K21A_MID", "20240501", "20251231");


        //HPB(K21A,BOT)
        PARTNO = "";
        ArrayList<String> HPB_K21A_BOT = (ArrayList<String>) initMap.get("HPB_K21A_BOT");
        for(int i=0; i < HPB_K21A_BOT.size(); i++) {
            PARTNO += HPB_K21A_BOT.get(i) + ",";
        }
        PARTNO = PARTNO.substring(0, PARTNO.length() - 1);
        partPublicationService.savePartPublication(PARTNO, "HPB_K21A_BOT", "20240501", "20251231");



        long endTime = System.currentTimeMillis();
        long secDiffTime = (endTime - startTime) / 1000;

        System.out.println("milli seconds :: " + (endTime - startTime));
        System.out.println("secDiffTime :: " + secDiffTime);

        return "ok";
    }

    //부품공용화 -> 상세화면
    //dashboard/searchPriceReductionPopRev
    @GetMapping("/searchPriceReductionPopRev")
    public String searchPriceReductionPopRev() {

        return "partPublic/searchPriceReductionPopRev";
    }

    //출하예정일 -> 상세화면
    /*@GetMapping("/searchPriceReductionDatePop")
    public String searchPriceReductionDatePop() {
        return "partPublic/searchPriceReductionDatePop";
    }*/


    //http://localhost:8070/dashboard/batchvDelete
    //dashboard/batchvDelete
    @GetMapping("/batchvDelete")
    @ResponseBody
    public String batchvDelete(Model model) {

        partPublicationService.deletePublic();
        partPublicationService.deletePublicData();
        return "ok";
    }

    //http://localhost:8070/dashboard/batchv1
    //dashboard/batchv1
    @GetMapping("/batchv1")
    @ResponseBody
    public String batchv1(Model model) {
        partPublicationService.scheduleProcessV1(); // CP 만 수행

        return "ok";
    }

    //http://localhost:8070/dashboard/batchv2
    //dashboard/batchv2
    @GetMapping("/batchv2")
    @ResponseBody
    public String batchv2(Model model) {
        partPublicationService.scheduleProcessV2(); // CP, LAMP 제외 품목 수행

        return "ok";
    }

    //http://localhost:8070/dashboard/batchv3
    @GetMapping("/batchv3")
    @ResponseBody
    public String batchv3(Model model) {
        partPublicationService.scheduleProcessV3(); // Lamp만 수행
        //partPublicationService.deleteLamp();

        return "ok";
    }

    //http://localhost:8070/dashboard/deleteLampETC
    @GetMapping("/deleteLampETC")
    @ResponseBody
    public String deleteLampETC(Model model) {
        partPublicationService.deleteLamp();

        return "ok";
    }


    //설치현황
    @GetMapping("/installDashboard")
    public String installDashboard() {

        return "installDashboard";
    }

    //층별자재현황
    @GetMapping("/floorDashboard")
    public String floorDashboard() {

        return "floorDashboard";
    }




 /*   @PostMapping("/findProductInfoAsBlockNo")
    @ResponseBody
    public PartInfoDTO findProductInfoAsBlockNo(String productOid, String blockNo) {

        PartInfoDTO result = ProductCommonUtil.findProductInfoAsBlockNo(productOid, blockNo);
        return result;
    }*/



}
