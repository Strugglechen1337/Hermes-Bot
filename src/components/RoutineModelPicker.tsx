import React from "react";
import { Cpu, Scale, Sparkles, Zap } from "lucide-react";
import type { RoutineModelChoice, RoutineModelTier } from "../lib/routineModel";

export interface RoutineModelPickerProps {
  choices: RoutineModelChoice[];
  selectedTier: RoutineModelTier | "custom";
  recommendedTier?: RoutineModelTier;
  recommendedReason?: string;
  botLiveModel?: string | null;
  disabled?: boolean;
  onSelect: (choice: RoutineModelChoice) => void;
}

export const RoutineModelPicker: React.FC<RoutineModelPickerProps> = ({
  choices,
  selectedTier,
  recommendedTier,
  recommendedReason,
  botLiveModel,
  disabled,
  onSelect,
}) => {
  return (
    <div className="routine-model-picker" role="radiogroup" aria-label="Modell für diese Routine">
      {choices.map((c) => {
        const active = selectedTier === c.tier;
        const isRec = recommendedTier === c.tier;
        const Icon = c.tier === "fast" ? Zap : c.tier === "balanced" ? Scale : Cpu;
        const modelHint =
          c.tier === "bot"
            ? botLiveModel
              ? `Live: ${botLiveModel}`
              : "Bot-Standard"
            : c.model || "";
        return (
          <button
            key={c.tier}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            className={`routine-model-option${active ? " selected" : ""}`}
            onClick={() => onSelect(c)}
          >
            <span className="routine-model-option-icon" aria-hidden="true">
              <Icon size={15} />
            </span>
            <span className="routine-model-option-body">
              <span className="routine-model-option-head">
                <span className="routine-model-option-title-wrap">
                  <span className="routine-model-option-title">{c.title}</span>
                  {isRec && (
                    <span className="routine-rec-pill">
                      <Sparkles size={10} /> Empfohlen
                    </span>
                  )}
                </span>
                {modelHint && <span className="routine-model-option-code">{modelHint}</span>}
              </span>
              <span className="routine-model-option-sub">{c.subtitle}</span>
            </span>
          </button>
        );
      })}
      {recommendedReason && (
        <div className="routine-rec-reason">
          <Sparkles size={12} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{recommendedReason}</span>
        </div>
      )}
    </div>
  );
};
