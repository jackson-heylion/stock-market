import { useCallback, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { request } from "./api";

export interface ResearchSymbol {
  /** 六位沪深 A 股代码。 */ code: string;
  /** 证券简称，等待行情时可为代码。 */ name: string;
}
export interface WatchList {
  /** 分组标识。 */ id: string;
  /** 用户填写的名称。 */ name: string;
  /** 分组内证券，按加入顺序保存。 */ symbols: ResearchSymbol[];
}
export interface PriceAlert {
  /** 规则标识。 */ id: string;
  /** 观察证券。 */ symbol: ResearchSymbol;
  /** 触发方向。 */ direction: "above" | "below";
  /** 触发阈值，元。 */ target: number;
  /** 服务端建立时点，UTC 毫秒。 */ createdAt: number;
  /** 首次触发证据，等待触发时为空。 */ trigger?: {
    /** 源端参考价，元。 */ price: number;
    /** 源端报价时点，UTC 毫秒。 */ time: number;
    /** 公开报价来源。 */ source: string;
  };
  /** 是否已读。 */ seen: boolean;
}
export interface TradeReview {
  /** 成交事实组成的关联键。 */ key: string;
  /** 用户填写的复盘记录。 */ text: string;
  /** 用户填写的交易标签。 */ tags: string[];
}
export interface WorkspaceProfile {
  /** 自选分组。 */ lists: WatchList[];
  /** 到价规则。 */ alerts: PriceAlert[];
  /** 成交笔记。 */ reviews: TradeReview[];
}
export interface WorkspaceDocument {
  /** 站点保存的研究资料。 */ profile: WorkspaceProfile;
  /** 服务端乐观锁版本。 */ revision: number;
}

const workspaceQuery = ["workspace"];
const getWorkspace = () => request<WorkspaceDocument>("/api/workspace");

export function useWorkspace() {
  const client = useQueryClient();
  const checking = useRef<Promise<WorkspaceDocument> | null>(null);
  const query = useQuery({ queryKey: workspaceQuery, queryFn: getWorkspace, refetchOnWindowFocus: true });
  const apply = useCallback((next: WorkspaceDocument) => {
    client.setQueryData<WorkspaceDocument>(workspaceQuery, current =>
      current && current.revision > next.revision ? current : next);
    return next;
  }, [client]);

  const save = useCallback(async (change: (current: WorkspaceProfile) => WorkspaceProfile) => {
    const current = client.getQueryData<WorkspaceDocument>(workspaceQuery) || await getWorkspace();
    try {
      return apply(await request<WorkspaceDocument>("/api/workspace", {
        method: "PUT",
        body: JSON.stringify({ revision: current.revision, profile: change(current.profile) }),
      }));
    } catch (error) {
      await client.invalidateQueries({ queryKey: workspaceQuery });
      throw error;
    }
  }, [apply, client]);

  const checkAlerts = useCallback(() => {
    if (checking.current) return checking.current;
    checking.current = request<WorkspaceDocument>("/api/workspace/check-alerts", { method: "POST" })
      .then(apply).finally(() => { checking.current = null; });
    return checking.current;
  }, [apply]);

  return { query, save, checkAlerts };
}

export type Workspace = ReturnType<typeof useWorkspace>;
